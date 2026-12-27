"use client";
import {useEffect} from "react";
import {supabase} from "../lib/supabase";
import {getSafetyRegistry,probeDeviceQueues,probeWorkTeamsClock} from "../lib/ridgefront-update-safety.mjs";
export default function WorkTeamsUpdateScope({userId,companyId,memberId}){
  useEffect(()=>{
    if(!userId||!companyId||!memberId)return;
    return getSafetyRegistry().registerScope({path:"/app/"+companyId+"/time",kind:"protected",
      probe:async()=>await probeDeviceQueues("workteams",window)&&await probeWorkTeamsClock(supabase(),userId,memberId)});
  },[userId,companyId,memberId]);
  return null;
}
