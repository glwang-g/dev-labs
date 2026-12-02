export async function inspectPython(command) {
  const result=await command('python3',['-I','-S','-B','-c',
    'import sys; print(".".join(map(str, sys.version_info[:3])))'],{timeout:2500});
  const version=result.code===0?result.output.trim():null;
  const numbers=version?.match(/^(\d+)\.(\d+)\.\d+$/);
  if (!numbers) return {status:'unavailable',minimum:'3.10',version:null};
  const [,major,minor]=numbers.map(Number);
  return {status:major>3||major===3&&minor>=10?'ready':'unsupported',minimum:'3.10',version};
}
