"use client";
import {useEffect} from "react";
import {installAutomaticUpdates} from "../lib/ridgefront-update-controller.mjs";
import {getSafetyRegistry,probeDeviceQueues,probeDeviceFallback} from "../lib/ridgefront-update-safety.mjs";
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
    // Explicit brochure-only pages: no operational clock/proof editor.
    // The original form/interaction and device-queue fences still apply.
    // Recheck fallback synchronously at the final navigation checkpoint.
    return getSafetyRegistry().registerScope({path:window.location.pathname,kind:"public",
      probe:()=>probeDeviceQueues(appId,window),finalCheck:()=>probeDeviceFallback(appId,window)});
  },[appId]);
  return null;
}
