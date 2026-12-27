"use client";
import {useEffect} from "react";
import {installAutomaticUpdates} from "../lib/ridgefront-update-controller.mjs";
import {getSafetyRegistry,probeDeviceQueues} from "../lib/ridgefront-update-safety.mjs";
export function RidgefrontUpdate({appId,build}){
  useEffect(()=>{
    if(!build)return;
    const registry=getSafetyRegistry(),unmount=registry.mount();
    const controller=installAutomaticUpdates({runningBuild:build,appId,
      prepareReload:registry.prepareReload,canReload:registry.canReload});
    return ()=>{controller.dispose();unmount()};
  },[appId,build]);
  return null;
}
export function PublicUpdateScope({appId}){
  useEffect(()=>{
    // This component is only mounted in the actual signed-out marketing
    // page, never inferred from a path that could also show company records.
    return getSafetyRegistry().registerScope({path:window.location.pathname,kind:"public",probe:()=>probeDeviceQueues(appId,window)});
  },[appId]);
  return null;
}
