use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection};

fn db_path() -> Result<PathBuf, String> {
    Ok(crate::keys::data_root()?.join("belen.db"))
}

fn open() -> Result<Connection, String> {
    open_at(db_path()?.as_path())
}

fn open_at(path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(path).map_err(|e| e.to_string())?;

    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS rooms (
            id TEXT PRIMARY KEY,
            json TEXT NOT NULL,
            updated_at INTEGER NOT NULL
        );",
    )
    .map_err(|e| e.to_string())?;

    // v2: composite (room_id, id) keys and a room-scoped FTS index. Older dev
    // databases are rebuilt; the room JSON in `rooms` is preserved.
    let version: i64 = conn
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .unwrap_or(0);
    if version < 2 {
        conn.execute_batch(
            "DROP TABLE IF EXISTS blocks_fts;
             DROP TABLE IF EXISTS blocks;
             PRAGMA user_version = 2;",
        )
        .map_err(|e| e.to_string())?;
    }

    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS blocks (
            room_id TEXT NOT NULL,
            id TEXT NOT NULL,
            seq INTEGER NOT NULL,
            kind TEXT NOT NULL,
            text TEXT,
            PRIMARY KEY (room_id, id)
        );
        CREATE INDEX IF NOT EXISTS blocks_room ON blocks(room_id, seq);
        CREATE VIRTUAL TABLE IF NOT EXISTS blocks_fts USING fts5(
            id UNINDEXED,
            room_id UNINDEXED,
            text
        );",
    )
    .map_err(|e| e.to_string())?;

    Ok(conn)
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn save_room(room_id: &str, json: &str) -> Result<(), String> {
    let mut conn = open()?;
    save_room_in(&mut conn, room_id, json)
}

fn save_room_in(conn: &mut Connection, room_id: &str, json: &str) -> Result<(), String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    tx.execute(
        "INSERT INTO rooms (id, json, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at",
        params![room_id, json, now_ms()],
    )
    .map_err(|e| e.to_string())?;

    // FTS rows are scoped by room; deleting by current block ids misses rows
    // whose ids were replaced by another room.
    tx.execute(
        "DELETE FROM blocks_fts WHERE room_id = ?1",
        params![room_id],
    )
    .map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM blocks WHERE room_id = ?1", params![room_id])
        .map_err(|e| e.to_string())?;

    let value: serde_json::Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
    let empty = Vec::new();
    let order = value["order"].as_array().unwrap_or(&empty);
    let by_id = value["byId"].as_object();

    for (seq, id) in order.iter().enumerate() {
        let Some(id) = id.as_str() else { continue };
        let Some(block) = by_id.and_then(|m| m.get(id)) else {
            continue;
        };
        let kind = block["kind"].as_str().unwrap_or("text");
        let text = block["text"].as_str().unwrap_or("");
        // A sub-agent's answer lives in `meta.output`; the block's own text is
        // only the skill's name — a label, not something said.
        let output = if kind == "worker" {
            block["meta"]["output"].as_str()
        } else {
            None
        };

        tx.execute(
            "INSERT OR REPLACE INTO blocks (room_id, id, seq, kind, text) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![room_id, id, seq as i64, kind, text],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO blocks_fts (id, room_id, text) VALUES (?1, ?2, ?3)",
            params![id, room_id, output.unwrap_or(text)],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())
}

pub fn load_room(room_id: &str) -> Result<Option<String>, String> {
    let conn = open()?;
    let mut stmt = conn
        .prepare("SELECT json FROM rooms WHERE id = ?1")
        .map_err(|e| e.to_string())?;
    let mut rows = stmt.query(params![room_id]).map_err(|e| e.to_string())?;

    match rows.next().map_err(|e| e.to_string())? {
        Some(row) => Ok(Some(row.get(0).map_err(|e| e.to_string())?)),
        None => Ok(None),
    }
}

#[derive(serde::Serialize)]
pub struct SearchHit {
    pub id: String,
    pub snippet: String,
}

/// Every block of `room_id` whose words include every term of `query`, in the
/// order the room says them. A term matches a whole word or its prefix, so
/// `trip` finds `trips`; at most `limit` rows come back.
pub fn search(query: &str, room_id: &str, limit: usize) -> Result<Vec<SearchHit>, String> {
    search_in(&open()?, query, room_id, limit)
}

fn search_in(
    conn: &Connection,
    query: &str,
    room_id: &str,
    limit: usize,
) -> Result<Vec<SearchHit>, String> {
    let terms: Vec<String> = query
        .split_whitespace()
        .filter(|t| !t.is_empty())
        .map(|t| format!("\"{}\"*", t.replace('"', "")))
        .collect();

    if terms.is_empty() {
        return Ok(Vec::new());
    }

    // The room filter rides the full-text scan, so the limit is spent on this
    // room's rows alone. rowid order is the room's own: `save_room` inserts
    // in `order`.
    let mut stmt = conn
        .prepare(
            "SELECT id, snippet(blocks_fts, 2, '<<', '>>', '…', 12)
             FROM blocks_fts
             WHERE blocks_fts MATCH ?1 AND room_id = ?2
             ORDER BY rowid
             LIMIT ?3",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![terms.join(" "), room_id, limit as i64], |row| {
            Ok(SearchHit {
                id: row.get(0)?,
                snippet: row.get(1)?,
            })
        })
        .map_err(|e| e.to_string())?;

    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A database of her own: no `BELEN_DATA_DIR`, nothing another test touches.
    fn with_db<T>(name: &str, run: impl FnOnce(&mut Connection) -> T) -> T {
        let dir = std::env::temp_dir().join(format!("belen-dbtest-{}-{}", std::process::id(), name));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("create the test folder");
        let mut conn = open_at(&dir.join("belen.db")).expect("open a fresh database");
        let out = run(&mut conn);
        let _ = conn.close();
        let _ = std::fs::remove_dir_all(&dir);
        out
    }

    fn block(id: &str, kind: &str, text: &str) -> serde_json::Value {
        serde_json::json!({ "id": id, "kind": kind, "text": text, "createdAt": 0 })
    }

    /// A room snapshot, saved the way the room saves it.
    fn save(conn: &mut Connection, room: &str, blocks: &[serde_json::Value]) {
        let order: Vec<&str> = blocks.iter().map(|b| b["id"].as_str().unwrap()).collect();
        let by_id: serde_json::Map<String, serde_json::Value> = blocks
            .iter()
            .map(|b| (b["id"].as_str().unwrap().to_string(), b.clone()))
            .collect();
        let json = serde_json::json!({ "id": room, "order": order, "byId": by_id });
        save_room_in(conn, room, &json.to_string()).expect("save");
    }

    fn ids(conn: &Connection, query: &str, room: &str, limit: usize) -> Vec<String> {
        search_in(conn, query, room, limit)
            .expect("search")
            .into_iter()
            .map(|hit| hit.id)
            .collect()
    }

    #[test]
    fn search_stays_inside_the_room() {
        with_db("scoped", |conn| {
            // The same block ids in both rooms, the way the probe leaves them.
            save(conn, "room-1", &[block("p1", "user", "plan the trip")]);
            save(
                conn,
                "probe-big",
                &[block("p1", "text", "a trip to the mountains"), block("p2", "text", "another trip")],
            );

            assert_eq!(ids(conn, "trip", "room-1", 21), ["p1"]);
            assert_eq!(ids(conn, "trip", "probe-big", 21), ["p1", "p2"]);
            assert!(
                ids(conn, "mountains", "room-1", 21).is_empty(),
                "another room's words must not be found here"
            );
        });
    }

    #[test]
    fn search_follows_the_room_and_honours_the_limit() {
        with_db("order", |conn| {
            save(
                conn,
                "room-1",
                &[
                    block("b1", "user", "trip to Lisbon"),
                    block("b2", "assistant", "the trips are listed"),
                    block("b3", "system", "Saved."),
                    block("b4", "assistant", "a triplicate form"),
                ],
            );

            // `trip` reaches `trips` and `triplicate`, in the order they were said.
            assert_eq!(ids(conn, "trip", "room-1", 21), ["b1", "b2", "b4"]);
            assert_eq!(ids(conn, "trip", "room-1", 2), ["b1", "b2"]);
            assert!(ids(conn, "  ", "room-1", 21).is_empty());

            // A room saved again replaces its rows; nothing is indexed twice.
            save(
                conn,
                "room-1",
                &[block("b1", "user", "trip to Lisbon"), block("b2", "assistant", "done with trips")],
            );
            assert_eq!(ids(conn, "trip", "room-1", 21), ["b1", "b2"]);
        });
    }

    #[test]
    fn sub_agent_output_is_searchable_and_tool_results_are_not() {
        with_db("indexed", |conn| {
            let mut worker = block("b1", "worker", "researcher");
            worker["meta"] = serde_json::json!({ "output": "the findings mention quokkas" });
            let mut tool = block("b2", "tool", "");
            tool["meta"] = serde_json::json!({ "output": "readme.txt mentions platypuses" });
            save(conn, "room-1", &[worker, tool]);

            assert_eq!(ids(conn, "quokkas", "room-1", 21), ["b1"]);
            // The skill's name is the row's label, not its words.
            assert!(ids(conn, "researcher", "room-1", 21).is_empty());
            assert!(
                ids(conn, "platypuses", "room-1", 21).is_empty(),
                "a tool preview is somebody else's words"
            );
        });
    }
}
