import {NextResponse} from "next/server";
import {createClient} from "@supabase/supabase-js";
import {STAFFING_TRAINING_VERSION,gradeStaffingTraining} from "../../../../lib/temp-staffing-training.mjs";
const url=process.env.NEXT_PUBLIC_SUPABASE_URL,anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,service=process.env.SUPABASE_SERVICE_ROLE_KEY;
export async function POST(req){
 try{
  const token=(req.headers.get("authorization")||"").replace(/^Bearer\s+/,"");
  const auth=createClient(url,anon,{global:{headers:{Authorization:`Bearer ${token}`}}});
  const {data:{user}}=await auth.auth.getUser(); if(!user)return NextResponse.json({error:"Sign in required."},{status:401});
  const b=await req.json(),grade=gradeStaffingTraining(b.role,b.answers);
  if(!b.companyId||!grade.passed)return NextResponse.json({error:"A complete passing knowledge check is required."},{status:400});
  const db=createClient(url,service);
  const {data:member}=await db.from("company_members").select("id,role").eq("company_id",b.companyId).eq("user_id",user.id).maybeSingle();
  if(!member)return NextResponse.json({error:"Company membership required."},{status:403});
  const role=["owner","admin","manager"].includes(member.role)?"manager":"worker";
  if(role!==b.role)return NextResponse.json({error:"Training role mismatch."},{status:403});
  const {data,error}=await db.from("temp_staffing_training_completions").upsert({company_id:b.companyId,member_id:member.id,role,course_version:STAFFING_TRAINING_VERSION,score:grade.correct,total:grade.total,passed_at:new Date().toISOString()},{onConflict:"company_id,member_id,role,course_version"}).select("id,passed_at,approved_at").single();
  if(error)return NextResponse.json({error:"Training completion could not be saved."},{status:500});
  return NextResponse.json({ok:true,completion:data});
 }catch{return NextResponse.json({error:"Training completion could not be saved."},{status:500});}
}
