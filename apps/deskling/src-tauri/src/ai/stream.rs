use super::*;
#[derive(Default, Clone)]
pub(super) struct ToolCallAccum {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) arguments: String,
}

pub(super) struct RoundResult {
    pub(super) text: String,
    pub(super) tool_calls: Vec<ToolCallAccum>,
    pub(super) usage: Option<TokenUsage>,
    pub(super) cancelled: bool,
}

/// 跑一轮流式请求：文本边收边发，工具调用分片累积。
fn next_sse_line(buffer: &mut Vec<u8>) -> Result<Option<String>, String> {
    let pos = buffer.iter().position(|b| *b == b'\n');
    if pos.unwrap_or(buffer.len()) > 2 * 1024 * 1024 {
        return Err("模型返回的单行数据过大".into());
    }
    let Some(pos) = pos else { return Ok(None) };
    let line = std::str::from_utf8(&buffer[..pos])
        .map_err(|_| "模型返回无效 UTF-8")?
        .trim_end_matches('\r')
        .to_owned();
    buffer.drain(..=pos);
    Ok(Some(line))
}

#[test]
fn stream_handles_split_utf8_and_rejects_invalid_frames() {
    let mut data = "data: 汉字\r\ndata: [DONE]\n".as_bytes().to_vec();
    let rest = data.split_off(7);
    assert_eq!(next_sse_line(&mut data).unwrap(), None);
    data.extend(rest);
    assert_eq!(
        next_sse_line(&mut data).unwrap().as_deref(),
        Some("data: 汉字")
    );
    assert_eq!(
        next_sse_line(&mut data).unwrap().as_deref(),
        Some("data: [DONE]")
    );
    assert!(next_sse_line(&mut vec![255, b'\n']).is_err());
    assert!(next_sse_line(&mut vec![0; 2 * 1024 * 1024 + 1]).is_err());
}

async fn until_cancelled<F: std::future::Future>(
    future: F,
    cancel: &AtomicBool,
) -> Option<F::Output> {
    let mut future = std::pin::pin!(future);
    while !cancel.load(Ordering::Acquire) {
        if let Ok(result) = tokio::time::timeout(Duration::from_millis(100), future.as_mut()).await
        {
            return Some(result);
        }
    }
    None
}

#[test]
fn cancellation_stops_while_waiting_for_headers() {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_time()
        .build()
        .unwrap();
    let flag = AtomicBool::new(false);
    rt.block_on(async {
        let stopped = until_cancelled(
            async {
                flag.store(true, Ordering::Release);
                std::future::pending::<()>().await
            },
            &flag,
        )
        .await;
        assert_eq!(stopped, None);
        assert_eq!(until_cancelled(async { 42 }, &flag).await, None);
    });
}

pub(super) async fn stream_round(
    client: &reqwest::Client,
    url: &str,
    key: Option<&str>,
    body: &serde_json::Value,
    on_event: &Channel<AiEvent>,
    cancel: &Arc<AtomicBool>,
) -> Result<RoundResult, String> {
    let mut request = client.post(url).json(body);
    if let Some(key) = key {
        request = request.bearer_auth(key);
    }
    let Some(response) = until_cancelled(request.send(), cancel).await else {
        return Ok(RoundResult {
            text: String::new(),
            tool_calls: vec![],
            usage: None,
            cancelled: true,
        });
    };
    let response = response.map_err(|e| format!("AI 请求失败：{e}"))?;
    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        let snippet: String = text.chars().take(500).collect();
        return Err(format!("AI 返回 {status}：{snippet}"));
    }

    let mut stream = response.bytes_stream();
    let mut buffer = Vec::<u8>::new();
    let mut text = String::new();
    let mut tool_calls: BTreeMap<usize, ToolCallAccum> = BTreeMap::new();
    let mut usage: Option<TokenUsage> = None;
    let mut cancelled = false;
    let mut finished = false;
    let mut finish_reason = None;

    loop {
        if cancel.load(Ordering::Relaxed) {
            cancelled = true;
            break;
        }
        match tokio::time::timeout(Duration::from_millis(200), stream.next()).await {
            Ok(Some(chunk)) => {
                let chunk = chunk.map_err(|e| format!("读取 AI 流失败：{e}"))?;
                buffer.extend_from_slice(&chunk);
                while let Some(line) = next_sse_line(&mut buffer)? {
                    let Some(data) = line.strip_prefix("data:") else {
                        continue;
                    };
                    let data = data.trim();
                    if data.is_empty() {
                        continue;
                    }
                    if data == "[DONE]" {
                        finished = true;
                        break;
                    }
                    let value = serde_json::from_str::<serde_json::Value>(data)
                        .map_err(|_| "模型返回无效的流式数据")?;
                    if !value["error"].is_null() {
                        return Err("模型在响应过程中返回错误".into());
                    }
                    if let Some(next) = usage_from_value(&value["usage"]) {
                        usage = Some(next);
                    }
                    let Some(choice) = value["choices"].get(0) else {
                        continue;
                    };
                    if let Some(reason) = choice["finish_reason"].as_str() {
                        finish_reason = Some(reason.to_owned());
                    }
                    if let Some(parts) = choice["delta"]["tool_calls"].as_array() {
                        for part in parts {
                            let index = part["index"].as_u64().unwrap_or(0) as usize;
                            let entry = tool_calls.entry(index).or_default();
                            if let Some(id) = part["id"].as_str() {
                                if !id.is_empty() {
                                    entry.id = id.to_string();
                                }
                            }
                            if let Some(name) = part["function"]["name"].as_str() {
                                if !name.is_empty() {
                                    entry.name.push_str(name);
                                }
                            }
                            if let Some(arguments) = part["function"]["arguments"].as_str() {
                                entry.arguments.push_str(arguments);
                            } else if let Some(arguments) =
                                part["function"]["arguments"].as_object()
                            {
                                entry.arguments.push_str(
                                    &serde_json::Value::Object(arguments.clone()).to_string(),
                                );
                            }
                        }
                    }
                    // 少数兼容实现不发分片，直接给完整 message.tool_calls。
                    if let Some(parts) = choice["message"]["tool_calls"].as_array() {
                        for (index, part) in parts.iter().enumerate() {
                            let entry = tool_calls.entry(index).or_default();
                            if let Some(id) = part["id"].as_str() {
                                entry.id = id.to_string();
                            }
                            if let Some(name) = part["function"]["name"].as_str() {
                                entry.name = name.to_string();
                            }
                            if let Some(arguments) = part["function"]["arguments"].as_str() {
                                entry.arguments = arguments.to_string();
                            }
                        }
                    }
                    let delta = choice["delta"]["content"]
                        .as_str()
                        .or_else(|| choice["message"]["content"].as_str());
                    if let Some(delta) = delta {
                        if !delta.is_empty() {
                            text.push_str(delta);
                            let _ = on_event.send(AiEvent::Delta {
                                text: delta.to_string(),
                            });
                        }
                    }
                }
            }
            Ok(None) => break,
            Err(_) => continue,
        }
        if finished {
            break;
        }
    }

    if !cancelled
        && ((!finished && (finish_reason.is_none() || !buffer.iter().all(u8::is_ascii_whitespace)))
            || matches!(finish_reason.as_deref(), Some("length" | "content_filter")))
    {
        return Err("模型输出中断或被截断，本轮未执行新的工具。请检查后重试。".into());
    }

    Ok(RoundResult {
        text,
        tool_calls: tool_calls.into_values().collect(),
        usage,
        cancelled,
    })
}
