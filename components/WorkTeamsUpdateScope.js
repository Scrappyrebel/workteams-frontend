"use client";
import {useEffect} from "react";
import {supabase} from "../lib/supabase";
import {getSafetyRegistry,probeDeviceFallback,probeDeviceQueues,probeWorkTeamsClock} from "../lib/ridgefront-update-safety.mjs";
export default function WorkTeamsUpdateScope({userId,companyId,memberId,surface="time",dashboardManager=false,notificationOwner=false}){
  useEffect(()=>{
    if(!userId||!companyId||!memberId||!["time","dashboard","connections","sales","notifications"].includes(surface))return;
    return getSafetyRegistry().registerScope({path:"/app/"+companyId+(surface==="dashboard"?"":"/"+surface),kind:"protected",
      requiredGuards:surface==="dashboard"?["shell-push-initial","dashboard-emergency",
        ...(dashboardManager?["dashboard-proof-settings","dashboard-feature-settings"]:[])]:
        (surface==="notifications"?["shell-push-initial","notifications-prefs","notifications-quiet",
          ...(!notificationOwner?["notifications-emergency"]:[])]:
        (surface==="connections"||surface==="sales"?["shell-push-initial"]:[])),
      probe:async()=>await probeDeviceQueues("workteams",window)&&await probeWorkTeamsClock(supabase(),userId,memberId)&&await probeDeviceQueues("workteams",window),
      finalCheck:()=>probeDeviceFallback("workteams",window)});
  },[userId,companyId,memberId,surface,dashboardManager,notificationOwner]);
  return null;
}
