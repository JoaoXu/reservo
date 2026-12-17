// Local design review only. Wrap the normal app so that navigation and forms still work.
import {createAppServer} from '../../src/server.ts';
import {readFileSync} from 'node:fs';
if(process.env.NODE_ENV==='production'||process.env.PLATFORM_DOMAIN!=='localhost') throw Error('Local only');
const app=createAppServer();
const handle=app.listeners('request')[0];
app.removeListener('request',handle);
app.on('request',(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 const file=name=>readFileSync(new URL(name,import.meta.url));
 if(url.pathname==='/preview.css')return res.writeHead(200,{'Content-Type':'text/css'}).end(file('palette.css')+'\n'+file('sections.css'));
 if(url.pathname==='/preview.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end(file('switch.js'));
 if(url.pathname==='/'){
 const end=res.end.bind(res);
 res.end=(body,...args)=>{
 if(typeof body==='string' && body.includes('<body class="home')){
 const theme=['b','c'].includes(url.searchParams.get('look'))?url.searchParams.get('look'):'a';
 body=body.replace('<html lang=', '<html data-look="'+theme+'" lang=')
 .replace('</head>', '<link rel="stylesheet" href="/preview.css"><script defer src="/preview.js"></script></head>')
 .replace('</body>', '<nav class="chooser" aria-label="Design"><button data-theme="a">A · Salvia</button><button data-theme="b">B · Siena</button><button data-theme="c">C · Luna</button></nav></body>');
 }
 return end(body,...args);
 };
 }
 handle(req,res);
});
app.listen(+process.env.PORT,'127.0.0.1');
