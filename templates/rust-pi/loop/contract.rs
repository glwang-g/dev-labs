use pi_workshop::{run, Message, Provider};
use std::{env, fs, path::PathBuf};

struct Model {
    requests: Vec<Vec<Message>>,
    id: String,
}
impl Provider for Model {
    fn reply(&mut self, messages: &[Message]) -> Message {
        self.requests.push(messages.to_vec());
        if self.requests.len() == 1 {
            return Message::Call {
                id: self.id.clone(),
            };
        }
        let answer = match messages.last() {
            Some(Message::Result { id, value }) if id == &self.id => {
                value.clone().unwrap_or_else(|_| "read failed".into())
            }
            _ => "no tool result".into(),
        };
        Message::Text(answer)
    }
}

fn scenario(exists: bool) {
    let seed = format!("{}-{exists}", std::process::id());
    let path =
        PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap()).join(format!("note-{seed}.txt"));
    let contents = format!("ledger {seed}：已归档");
    if exists {
        fs::write(&path, &contents).unwrap();
    }
    let mut model = Model {
        requests: vec![],
        id: format!("read-{seed}"),
    };
    let history = run(&mut model, &path, "read the note".into());
    if exists {
        fs::remove_file(path).unwrap();
    }
    println!(
        "文件内容 = {:?}\n模型请求 = {:#?}\n最终消息 = {:?}",
        exists.then_some(&contents),
        model.requests,
        history.last()
    );
    assert_eq!(model.requests.len(), 2);
    assert_eq!(model.requests[0], [Message::User("read the note".into())]);
    let sent = &model.requests[1];
    assert!(
        matches!(&sent[..], [Message::User(_), Message::Call {id: a}, Message::Result {id: b, value}]
        if a == &model.id && b == a && if exists {value.as_ref() == Ok(&contents)} else {value.is_err()}),
        "第二次模型请求需要包含对应调用 ID 的真实读取结果"
    );
    assert_eq!(&history[..sent.len()], sent);
    let expected = if exists {
        contents
    } else {
        "read failed".into()
    };
    assert_eq!(history.last(), Some(&Message::Text(expected)));
}
#[test]
fn file_content_reaches_second_request() {
    scenario(true);
}
#[test]
fn read_failure_reaches_second_request() {
    scenario(false);
}
