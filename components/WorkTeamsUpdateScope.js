"use client";
import {useEffect} from "react";
import {supabase} from "../lib/supabase";
import {getSafetyRegistry,probeDeviceQueues,probeWorkTeamsClock} from "../lib/ridgefront-update-safety.mjs";
export default function WorkTeamsUpdateScope({userId,companyId,memberId,surface="time",dashboardManager=false}){
  useEffect(()=>{
    if(!userId||!companyId||!memberId||!["time","dashboard","connections","sales"].includes(surface))return;
    return getSafetyRegistry().registerScope({path:"/app/"+companyId+(surface==="dashboard"?"":"/"+surface),kind:"protected",
      requiredGuards:surface==="dashboard"?["shell-push-initial","dashboard-emergency",
        ...(dashboardManager?["dashboard-proof-settings","dashboard-feature-settings"]:[])]:
        (surface==="connections"||surface==="sales"?["shell-push-initial"]:[]),
      probe:async()=>await probeDeviceQueues("workteams",window)&&await probeWorkTeamsClock(supabase(),userId,memberId)});
  },[userId,companyId,memberId,surface,dashboardManager]);
  return null;
}
