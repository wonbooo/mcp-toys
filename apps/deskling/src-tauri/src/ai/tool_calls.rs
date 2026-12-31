use super::stream::ToolCallAccum;
type Prepared = (String, String, String, serde_json::Value);
pub(super) fn prepare(
    calls: &[ToolCallAccum],
    round_index: usize,
) -> (Vec<Prepared>, Vec<serde_json::Value>) {
    let mut prepared = Vec::new();
    for (index, call) in calls.iter().enumerate() {
        let id = if call.id.trim().is_empty() {
            format!("call_{round_index}_{index}")
        } else {
            call.id.clone()
        };
        let name = if call.name.trim().is_empty() {
            "unknown".to_string()
        } else {
            call.name.trim().to_string()
        };
        let raw = if call.arguments.trim().is_empty() {
            "{}".to_string()
        } else {
            call.arguments.clone()
        };
        let args = serde_json::from_str::<serde_json::Value>(&raw)
            .unwrap_or_else(|_| serde_json::json!({}));
        prepared.push((id, name, raw, args));
    }
    let tool_calls_json: Vec<serde_json::Value> = prepared
        .iter()
        .map(|(id, name, raw, _)| {
            serde_json::json!({
                "id": id,
                "type": "function",
                "function": { "name": name, "arguments": raw }
            })
        })
        .collect();

    (prepared, tool_calls_json)
}
