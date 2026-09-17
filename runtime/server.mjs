import { createServer } from "node:http";
import { readFileSync, statSync, realpathSync } from "node:fs";
import { resolve, extname, sep } from "node:path";
const types={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json; charset=utf-8",".png":"image/png",".svg":"image/svg+xml",".jpg":"image/jpeg",".webp":"image/webp",".woff2":"font/woff2"};
export async function serveDirectory(directory,{port=0}={}){
 const root=realpathSync(directory);
 const server=createServer((req,res)=>{
  try{
   const pathname=decodeURIComponent(new URL(req.url,"http://localhost").pathname);
   if(pathname.split("/").some(part=>part.startsWith(".env")||[".git",".worktrees","node_modules","DerivedData"].includes(part)))throw new Error("Private project path");
   let path=resolve(root,"."+pathname);if(path!==root&&!path.startsWith(root+sep))throw new Error("Outside root");
   if(statSync(path).isDirectory())path=resolve(path,"index.html");
   path=realpathSync(path);if(path!==root&&!path.startsWith(root+sep))throw new Error("Outside root");
   const bytes=readFileSync(path);res.writeHead(200,{"Content-Type":types[extname(path)]||"application/octet-stream","Cache-Control":"no-store"});res.end(bytes);
  }catch{res.writeHead(404,{"Content-Type":"text/plain"});res.end("Not found");}
 });
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,"127.0.0.1",resolve);});
 return {url:"http://127.0.0.1:"+server.address().port,close:()=>new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()))};
}
