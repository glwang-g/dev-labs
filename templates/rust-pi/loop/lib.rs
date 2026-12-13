use std::{fs, path::Path};

#[derive(Clone, Debug, PartialEq)]
pub enum Message {
    User(String),
    Call {
        id: String,
    },
    Result {
        id: String,
        value: Result<String, String>,
    },
    Text(String),
}

pub trait Provider {
    fn reply(&mut self, history: &[Message]) -> Message;
}

pub fn run(provider: &mut impl Provider, file: &Path, prompt: String) -> Vec<Message> {
    let mut history = vec![Message::User(prompt)];
    let request = provider.reply(&history);
    if let Message::Call { id } = &request {
        let _result = Message::Result {
            id: id.clone(),
            value: fs::read_to_string(file).map_err(|e| e.kind().to_string()),
        };
        history.push(request);
        // TODO：确保下一次模型调用能看到本次工具调用及其结果。
    }
    let answer = provider.reply(&history);
    history.push(answer);
    history
}
