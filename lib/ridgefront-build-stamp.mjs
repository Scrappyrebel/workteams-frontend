import { mkdirSync,readFileSync,writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
const allowed=/^[A-Za-z0-9][A-Za-z0-9._-]{5,127}$/;
const valid=s=>typeof s==="string"&&allowed.test(s);
export function freshBuildStamp(env=process.env,nonce=randomUUID){
  const build=env.VERCEL_DEPLOYMENT_ID||("rf-"+nonce());
  if(!valid(build))throw new Error("Invalid Ridgefront release stamp");
  return build;
}
export function stampBuild(root=process.cwd(),env=process.env,nonce=randomUUID){
  const build=freshBuildStamp(env,nonce),dir=resolve(root,"public");
  mkdirSync(dir,{recursive:true});
  writeFileSync(resolve(dir,"version.json"),JSON.stringify({build})+"\n","utf8");
  return build;
}
export function readBuildStamp(root=process.cwd(),env=process.env){
  const value=JSON.parse(readFileSync(resolve(root,"public","version.json"),"utf8"));
  if(!value||!valid(value.build))throw new Error("Missing or invalid Ridgefront build stamp");
  if(env.VERCEL_DEPLOYMENT_ID&&env.VERCEL_DEPLOYMENT_ID!==value.build)throw new Error("Ridgefront build stamp does not match deployment");
  return value.build;
}
export function releaseConfig(phase,root=process.cwd(),env=process.env){
  if(phase!=="phase-production-build"&&phase!=="phase-production-server")return null;
  const build=readBuildStamp(root,env);
  // Asset prefix (tested on Next 15 webpack and Next 16 Turbopack);
  // do not turn on deploymentId's independent automatic hard navigation.
  const prefix="/_next/static/rf-build/"+build;
  return {build,prefix,config:{assetPrefix:prefix,generateBuildId:async()=>build,
    env:{NEXT_PUBLIC_RIDGEFRONT_BUILD:build},
    async rewrites(){return {beforeFiles:[{source:prefix+"/_next/static/:asset*",destination:"/_next/static/:asset*"}],afterFiles:[],fallback:[]}}}};
}
export const versionHeaders=[
  {key:"Cache-Control",value:"no-store, max-age=0, must-revalidate"},
  {key:"CDN-Cache-Control",value:"no-store"},
  {key:"Vercel-CDN-Cache-Control",value:"no-store"}
];
