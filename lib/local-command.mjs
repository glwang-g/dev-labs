import {spawn} from 'node:child_process';

export function runLocalCommand(bin, args, { cwd, input, timeout = 7000, env = {}, home = cwd, captureChannels=false } = {}) {
  return new Promise(resolve => {
    const stdio = captureChannels ? ['pipe', 'pipe', 'pipe', 'pipe'] : ['pipe', 'pipe', 'pipe'];
    const child = spawn(bin, args, { cwd, env: { PATH: process.env.PATH, HOME: home, LANG: 'en_US.UTF-8', ...env }, stdio });
    let output = '', expired = false, outputTooLarge = false, settled = false;
    const channels=captureChannels?{stdout:'',stderr:'',trace:'',truncated:false}:null;
    const finish = result => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(channels?{...result,...channels}:result);
      }
    };
    const timer = setTimeout(() => { expired = true; child.kill('SIGKILL'); }, timeout);
    const capture = chunk => {
      if (outputTooLarge) return;
      output += chunk;
      if (output.length > 60000) {
        outputTooLarge = true;
        output = '';
        child.kill('SIGKILL');
      }
    };
    if (channels) {
      for (const [stream,pipe] of [['stdout',child.stdout],['stderr',child.stderr],['trace',child.stdio[3]]]) {
        pipe.setEncoding('utf8').on('data',chunk=>{
          const limit=stream==='trace'?60000:4000;
          const remaining=limit-channels[stream].length;
          channels[stream]+=chunk.slice(0,remaining);
          if (chunk.length>remaining) {
            if (stream==='trace') {outputTooLarge=true;child.kill('SIGKILL');}
            else channels.truncated=true;
          }
        });
      }
    } else {
      child.stdout.setEncoding('utf8').on('data',capture);
      child.stderr.setEncoding('utf8').on('data',capture);
    }
    child.on('error', e => finish({ code: 1, output: e.message }));
    child.on('close', code => finish({
      code: outputTooLarge ? null : code,
      output: outputTooLarge ? '执行输出超过 60000 字符上限。请减少日志或分段查看改动。' : expired ? '执行超时，已停止。' : output
    }));
    child.stdin.on('error', () => {}); child.stdin.end(input || '');
  });
}
