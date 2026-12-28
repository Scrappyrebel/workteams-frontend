import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { readWorkTeamsLaborSnapshot } from '../../../lib/workteams-hourly-labor.mjs';
// Isolated proposal. Existing caller token and RLS, no service-role override.
const noStore={'Cache-Control':'private, no-store, max-age=0'};
export const dynamic='force-dynamic';
export async function GET(req){
 try{const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
 if(!token)return NextResponse.json({error:'Sign in required.'},{status:401,headers:noStore});
 const companyId=new URL(req.url).searchParams.get('companyId');
 if(!companyId)return NextResponse.json({error:'Select a company.'},{status:400,headers:noStore});
 const sb=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false,autoRefreshToken:false}});
 const data=await readWorkTeamsLaborSnapshot(sb,companyId);return NextResponse.json(data,{headers:noStore});
 }catch{return NextResponse.json({error:'Private labor planning unavailable.'},{status:403,headers:noStore});}
}
