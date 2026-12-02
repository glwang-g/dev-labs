const http = require('node:http');

function createService(inventory) {
  return http.createServer(async (req,res)=>{
    const send=(status,body)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));};
    if (req.url==='/stock' && req.method==='GET') return send(200,inventory.snapshot());
    const match=/^\/reservations\/([a-zA-Z0-9-]+)$/.exec(req.url);
    if (!match) return send(404,{});
    const [,orderId]=match;
    if (req.method==='DELETE') return send(inventory.release(orderId),{});
    if (req.method!=='POST') return send(405,{});
    let lines;
    try {
      let raw='';
      for await (const chunk of req) {
        raw+=chunk;
        if (raw.length>10000) return send(413,{});
      }
      lines=JSON.parse(raw);
    } catch { return send(400,{}); }
    if (!Array.isArray(lines)||!lines.length||lines.some(line=>!line || typeof line.sku!=='string' ||
        !/^[a-z][a-z0-9-]*$/.test(line.sku)||!Number.isSafeInteger(line.quantity)||line.quantity<=0)||
        new Set(lines.map(line=>line.sku)).size!==lines.length) return send(400,{});
    return send(inventory.reserve(orderId,lines),{});
  });
}

module.exports={createService};
