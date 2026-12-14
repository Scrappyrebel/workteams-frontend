"use client";
import {useState} from "react";
import Link from "next/link";
import {supabase} from "../../../../lib/supabase";
import {STAFFING_TRAINING_VERSION,STAFFING_TRAINING,gradeStaffingTraining} from "../../../../lib/temp-staffing-training.mjs";

export default function StaffingTraining({role,companyId}) {
  const course=STAFFING_TRAINING[role];
  const [answers,setAnswers]=useState({});
  const [result,setResult]=useState(null);
  const [saveState,setSaveState]=useState("");
  if(!course)return null;
  const progress=gradeStaffingTraining(role,answers);
  return <section className="panel" style={{padding:20,marginTop:16}}>
    <h2>{course.title}</h2>
    <p>Version {STAFFING_TRAINING_VERSION}. This orientation supplements required skills tests and observed practice. Passing the knowledge check is not a certificate or permission to dispatch.</p>
    {course.lessons.map(([heading,body])=><details key={heading} style={{marginTop:10}}><summary><strong>{heading}</strong></summary><p>{body}</p></details>)}
    <h3>Knowledge check</h3>
    <form onSubmit={async e=>{e.preventDefault();const graded=gradeStaffingTraining(role,answers);setResult(graded);setSaveState("");if(graded.passed){const {data:{session}}=await supabase().auth.getSession();const res=await fetch("/api/temp/training",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${session?.access_token||""}`},body:JSON.stringify({companyId,role,answers})});const json=await res.json();setSaveState(res.ok?"Completion saved. Manager approval remains required where applicable.":json.error||"Completion could not be saved.");}}}>
      {course.questions.map(([id,question,options,,explanation],i)=><fieldset key={id} style={{border:"1px solid var(--border)",borderRadius:8,margin:"10px 0",padding:12,minWidth:0}}>
        <legend style={{fontWeight:600}}>{i+1}. {question}</legend>
        {options.map((option,index)=><label key={option} style={{display:"flex",alignItems:"flex-start",gap:8,margin:"8px 0"}}>
          <input type="radio" name={"staffing-"+role+"-"+id} checked={answers[id]===index} onChange={()=>{setResult(null);setAnswers(a=>({...a,[id]:index}));}}/>{option}
        </label>)}
        {result&&<p role="status">{result.missed.includes(id)?"Review: "+explanation:"Correct."}</p>}
      </fieldset>)}
      <p>{progress.answered} of {progress.total} answered</p>
      <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
        <button type="submit" className="btn-primary" disabled={progress.answered!==progress.total}>Check answers</button>
        <button type="button" className="btn-ghost" onClick={()=>{setAnswers({});setResult(null);}}>Start again</button>
      </div>
    </form>
    {result&&<div role="status" style={{marginTop:12}}>
      <strong>{result.correct}/{result.total} correct — {result.passed?"Knowledge check passed in this session":"Review the missed scenarios and retry"}</strong>
      <p>{result.passed?"All answers were verified. This result is not saved as official training completion. A trainer must verify observed practice and record sign-off through the approved training process.":"All answers must be correct to pass."}</p>
    </div>}
    {saveState&&<p role="status">{saveState}</p>}
    <p style={{marginTop:12}}><Link href={"/app/"+encodeURIComponent(companyId)+"/training"}>Open the existing Training Academy</Link></p>
  </section>;
}
