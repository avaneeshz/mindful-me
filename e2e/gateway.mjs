import http from 'node:http'; import crypto from 'node:crypto'
const secret='local-only-test-secret-0123456789abcdef'
const N=({g:'b',h:'c'})[process.env.U]||process.env.U||'1';export const UID=`${N.repeat(8)}-${N.repeat(4)}-4${N.repeat(3)}-8${N.repeat(3)}-${N.repeat(12)}`
const b=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
const exp=Math.floor(Date.now()/1000)+86400*5
const h=b({alg:'HS256',typ:'JWT'})+'.'+b({sub:UID,role:'authenticated',aud:'authenticated',exp})
export const token=h+'.'+crypto.createHmac('sha256',secret).update(h).digest('base64url')
export const user={id:UID,aud:'authenticated',role:'authenticated',email:'local@example.test',app_metadata:{},user_metadata:{},created_at:'2026-01-01T00:00:00Z'}
export const session={access_token:token,refresh_token:'r',token_type:'bearer',expires_in:432000,expires_at:exp,user}
if(process.argv[2]==='serve') http.createServer((q,r)=>{
 const cors={'access-control-allow-origin':'*','access-control-allow-headers':q.headers['access-control-request-headers']||'*','access-control-allow-methods':'*','access-control-expose-headers':'*'}
 if(q.method==='OPTIONS'){r.writeHead(204,cors);return r.end()}
 if(q.url.startsWith('/rest/v1')){const hd={...q.headers,host:'x'};if(!/eyJ/.test(hd.authorization||''))delete hd.authorization
  const p=http.request({port:3399,path:q.url.slice(8)||'/',method:q.method,headers:hd},x=>{r.writeHead(x.statusCode,{...x.headers,...cors});x.pipe(r)});p.on('error',()=>{r.writeHead(502,cors);r.end()});return q.pipe(p)}
 r.writeHead(200,{...cors,'content-type':'application/json'});r.end(JSON.stringify(q.url.includes('/user')?{...user,id:JSON.parse(Buffer.from((q.headers.authorization||'').split('.')[1]||'e30','base64url')).sub||UID}:q.url.includes('/token')?session:{}))
}).listen(3398)
