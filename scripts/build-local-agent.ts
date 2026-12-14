import {mkdir,mkdtemp,copyFile,writeFile} from 'node:fs/promises';import {resolve,join} from 'node:path';import {createHash} from 'node:crypto';
import {ROLE_CATALOG_VERSION} from '../packages/contracts/src/role-catalog.ts';
import {loadKnowledgeWorkspace} from '../apps/agent/src/knowledge/catalog.ts';
import {buildKnowledgeCatalog} from '../apps/agent/src/knowledge/curation.ts';
export async function buildLocalAgent(){
 const mac=process.platform==='darwin'&&process.arch==='arm64';
 if(!mac&&(process.platform!=='win32'||process.arch!=='x64'))throw Error('LOCAL_BUILD_PLATFORM_UNSUPPORTED');
 const binary=mac?'bun':'bun.exe';
 const source=mac?process.execPath:resolve('node_modules/@oven/bun-windows-x64/bin/bun.exe');
 const root=resolve('.cache/local-agent-build');await mkdir(root,{recursive:true});const output=await mkdtemp(join(root,'本地 agent-'));await mkdir(join(output,'assets'));
 const result=await Bun.build({entrypoints:[resolve('apps/agent/src/local/index.ts')],outdir:output,target:'bun',format:'esm',naming:'runtime.js',minify:false});
 if(!result.success)throw Error('LOCAL_BUILD_FAILED');await copyFile(source,join(output,binary));
 const files=[];for(const name of ['runtime.js',binary])files.push({name,sha256:createHash('sha256').update(Buffer.from(await Bun.file(join(output,name)).arrayBuffer())).digest('hex')});
 const ws=loadKnowledgeWorkspace(),curated=buildKnowledgeCatalog(ws,{mode:'draft-preview'});
 const workspaceDigest=createHash('sha256').update(JSON.stringify({items:ws.items,sources:ws.sources,dossiers:ws.dossiers,reviews:ws.reviews})).digest('hex');
  await writeFile(join(output,'assets','manifest.json'),JSON.stringify({version:1,mode:'local-runtime',defaultSessionMode:'offline-fixture',protocolVersion:1,profileSchemaVersion:4,knowledge:'embedded-pinned-development-catalog',knowledgeCatalog:{version:'catalog-v1',roleCatalogVersion:ROLE_CATALOG_VERSION,workspaceDigest,counts:curated.summary},files},null,2)+'\n',{flag:'wx'});
 return{output,executable:join(output,binary),entry:join(output,'runtime.js'),assetsRoot:join(output,'assets')};
}
if(import.meta.main){try{console.log(JSON.stringify(await buildLocalAgent()));}catch{console.error('LOCAL_BUILD_FAILED');process.exitCode=1;}}
