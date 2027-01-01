"use client";

import { forwardRef, useImperativeHandle, useRef, useState, useEffect, useLayoutEffect } from "react";
import * as tus from "tus-js-client";
import {uploadWorkTeamsB2Video} from "../lib/workteams-b2-client";
import { supabase } from "../lib/supabase";
import { NO_COMMUNICATION_BOOK_NOTE } from "../lib/no-book-proof";
import { chooseRecorderMimeType, inspectRecordedMp4 } from "../lib/recording-integrity.mjs";
import { registerUpdateBlocker } from "../lib/update-checkpoint.mjs";
import { vaultPut, vaultGet, vaultRemove } from "../lib/media-vault.mjs";

const MAX_VIDEO_SECONDS = 10 * 60;
const MAX_ACTIVE_VIDEO_MS = MAX_VIDEO_SECONDS * 1000;
// Supabase's free tier limits EACH stored object to 50 MB, not the
// total recording duration. Split large files without changing 10-minute rule.
const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
const VIDEO_PART_BYTES = 40 * 1024 * 1024;
const TUS_CHUNK_BYTES = 6 * 1024 * 1024;
// Upload stall budget (Dec 11, 2026 livelock class — the Workforce
// clock-out stranded by a resumable upload that looped forever on a
// dead connection): tus-js-client sets no per-request timeout, so a
// connection that dies mid-chunk can leave the upload promise
// unsettled forever. If no bytes move for this long, the upload is
// aborted and fails VISIBLY; Retry resumes from the last
// server-confirmed offset. Progress, not wall-clock, is the budget —
// a slow but moving upload is never killed.
const UPLOAD_STALL_MS = 30 * 1000;

function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function extForMime(mime) {
  if (!mime) return "mp4";
  if (mime.includes("mp4")) return "mp4";
  if (mime.includes("webm")) return "webm";
  return "mp4";
}

// EndShiftProof: one integrated end-of-shift proof block.
// - Live in-app walkthrough recording via MediaRecorder (no file picker).
// - Book photo via camera capture.
// - Video and photo upload INDEPENDENTLY via resumable TUS / storage upload.
// - Proof rows link to the time entry (shift_videos.time_entry_id,
//   comm_book.time_entry_id).
// - Required proof (spec 2026-10-23): when requireVideo / requireBook is on,
//   that kind must be uploaded — OR the employee saves an override with a
//   REQUIRED free-text reason ("I can't upload this") via
//   POST /api/time/clock-out/override, which persists a shift_proof_overrides
//   row the completion API accepts in place of the proof row and flags the
//   time entry for manager review.
// Exposes via ref: hasPendingUploads(), waitForUploads().
const EndShiftProof = forwardRef(function EndShiftProof(
  { companyId, memberId, entryId, locationId, locationName, enableVideo = true, enableBook = true, requireVideo = false, requireBook = false, onProofUploaded },
  ref
) {
  // The parent keys this panel by shift. Persistent recovery uses the entry vault.
  const recordingRef = useRef(null);
  const cameraRequestRef = useRef(false);
  const isiOS = typeof navigator !== "undefined" && (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

  // --- recording state ---
  const [recState, setRecState] = useState("idle"); // idle|recording|paused|recorded|uploading|uploaded
  const [recSeconds, setRecSeconds] = useState(0); // active recorded time (excludes pauses)
  const [videoError, setVideoError] = useState("");
  const [videoIntegrityWarning, setVideoIntegrityWarning] = useState("");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadFailed, setUploadFailed] = useState(false);
  const [videoSaved, setVideoSaved] = useState(false);

  // --- book photo state ---
  const [photoFile, setPhotoFile] = useState(null);
  const [photoState, setPhotoState] = useState("idle"); // idle|ready|uploading|uploaded
  const [photoError, setPhotoError] = useState("");
  const [photoProgress, setPhotoProgress] = useState(0);
  const [noBookAtLocation, setNoBookAtLocation] = useState(false);
  const [noBookStatus, setNoBookStatus] = useState("idle"); // idle|saving|saved|error
  const [noBookError, setNoBookError] = useState("");

  // --- proof override state (per kind): "I can't upload this" + reason ---
  const [videoOverrideOpen, setVideoOverrideOpen] = useState(false);
  const [videoOverrideReason, setVideoOverrideReason] = useState("");
  const [videoOverrideStatus, setVideoOverrideStatus] = useState("idle"); // idle|saving|saved|error
  const [videoOverrideError, setVideoOverrideError] = useState("");
  const [bookOverrideOpen, setBookOverrideOpen] = useState(false);
  const [bookOverrideReason, setBookOverrideReason] = useState("");
  const [bookOverrideStatus, setBookOverrideStatus] = useState("idle"); // idle|saving|saved|error
  const [bookOverrideError, setBookOverrideError] = useState("");

  const [done, setDone] = useState(false);
  // Media vault (offline proof): set when this entry has proof saved
  // on the phone that still needs to upload.
  const [vaultNote, setVaultNote] = useState("");

  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const mimeRef = useRef("");
  const integrityWarningRef = useRef("");
  const segStartRef = useRef(0); // when the current active segment started
  const activeMsRef = useRef(0); // accumulated active ms (excludes paused time)
  const timerRef = useRef(null);
  const deadlineTimerRef = useRef(null);
  const stopRequestedRef = useRef(false);
  const previewRef = useRef(null);
  const photoRef = useRef(null);
  const tusUploadRef = useRef(null);
  const videoPathRef = useRef("");
  const videoUploadPromiseRef = useRef(null);
  const photoUploadPromiseRef = useRef(null);
  const videoSavedRef = useRef(false);
  const photoSavedRef = useRef(false);
  const noBookSelectedRef = useRef(false);
  const noBookSavedRef = useRef(false);
  const noBookSavePromiseRef = useRef(null);
  const videoOverrideSavedRef = useRef(false);
  const bookOverrideSavedRef = useRef(false);
  const overrideSavingRef = useRef(0); // in-flight override saves
  const waitersRef = useRef([]); // resolve fns waiting for uploads

  // Reuse previously verified required uploads after a reload. This read-only
  // check never closes the entry and does not accept employee exceptions.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (navigator.onLine === false) return;
      const { data: { session } } = await supabase().auth.getSession();
      if (!session || cancelled) return;
      const response = await fetch("/api/time/clock-out/complete", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ companyId, entryId, validateOnly: true, inspectOnly: true }),
      });
      const result = await response.json();
      if (!response.ok || !result.verified || cancelled) return;
      if (result.requireVideo && result.verified.walkthrough && !recordingRef.current && !videoUploadPromiseRef.current && !streamRef.current) {
        videoSavedRef.current = true; setVideoSaved(true); setRecState("uploaded");
      }
      if (result.requirePhoto && result.verified.book && !photoUploadPromiseRef.current && !photoRef.current?.files?.length) {
        photoSavedRef.current = true; setPhotoState("uploaded");
      }
    })().catch(() => { /* Server still verifies every online clock-out. */ });
    return () => { cancelled = true; };
  }, [companyId, memberId, entryId]);

  // Clock shows ACTIVE recording time only. The independent one-shot deadline
  // below stops MediaRecorder exactly at the ten-minute active-time limit,
  // without relying on React renders or a delayed display interval.
  useEffect(() => {
    if (recState === "recording") {
      timerRef.current = setInterval(() => {
        const active = activeMsRef.current + (Date.now() - segStartRef.current);
        setRecSeconds(Math.min(MAX_VIDEO_SECONDS, Math.floor(active / 1000)));
        // Backup to the one-shot deadline, in case timers race or a mobile
        // browser delays one of them.
        if (active >= MAX_ACTIVE_VIDEO_MS) finishRecording(true);
      }, 250);
    } else {
      clearInterval(timerRef.current);
    }
    return () => clearInterval(timerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recState]);

  function armAutoStopDeadline() {
    clearTimeout(deadlineTimerRef.current);
    const active = activeMsRef.current + (Date.now() - segStartRef.current);
    const remaining = Math.max(0, MAX_ACTIVE_VIDEO_MS - active);
    deadlineTimerRef.current = setTimeout(() => finishRecording(true), remaining);
  }

  // Stop camera tracks on unmount
  useEffect(() => {
    return () => {
      clearInterval(timerRef.current);
      clearTimeout(deadlineTimerRef.current);
      try { streamRef.current?.getTracks().forEach((t) => t.stop()); } catch {}
    };
  }, []);

  // Attach the live camera stream to the preview element whenever it mounts.
  // (The preview only renders once recording starts, so this must happen in an
  // effect — attaching it in startRecording runs before the element exists.)
  useEffect(() => {
    const el = previewRef.current;
    const stream = streamRef.current;
    if ((recState === "recording" || recState === "paused") && el && stream) {
      el.muted = true; // property, not just attribute — required for autoplay
      el.setAttribute("muted", "");
      el.setAttribute("playsinline", "");
      el.srcObject = stream;
      const tryPlay = () => el.play().catch(() => {});
      // iOS sometimes needs a beat before the stream is renderable
      tryPlay();
      const t = setTimeout(tryPlay, 500);
      // Diagnostic: if the video has no dimensions after metadata loads,
      // the stream has no usable video track.
      const onMeta = () => {
        if (el.videoWidth === 0) {
          setVideoError("Camera opened but no picture is coming through. Try closing other camera apps and retry.");
        }
      };
      el.addEventListener("loadedmetadata", onMeta);
      return () => { clearTimeout(t); el.removeEventListener("loadedmetadata", onMeta); };
    }
  }, [recState]);

  function notifyWaiters() {
    if (!hasPendingUploads()) {
      const ws = waitersRef.current;
      waitersRef.current = [];
      ws.forEach((r) => r());
    }
  }

  function hasPendingUploads() {
    // A FAILED upload needs an explicit Retry; never wait forever on it.
    // A SAVED override satisfies its kind, so it is never "pending".
    const videoPending = enableVideo &&
      ["recording", "paused", "finishing", "recorded", "uploading"].includes(recState) &&
      !videoSavedRef.current && !videoOverrideSavedRef.current;
    const photoPending = enableBook && !!photoFile && !noBookSelectedRef.current && !photoSavedRef.current && !bookOverrideSavedRef.current;
    // A no-book report is a real, persisted alternative to a photo. It is
    // may be deferred for offline finishing; it cannot waive the online proof gate.
    const noBookPending = enableBook && noBookSelectedRef.current && !noBookSavedRef.current && !bookOverrideSavedRef.current;
    // An override save in flight must finish before completion is attempted.
    const overridePending = overrideSavingRef.current > 0;
    return videoPending || photoPending || noBookPending || overridePending;
  }

  // Own native recording/camera/upload checkpoint, including the gaps
  // before a React render or before the durable vault write completes.
  // It also covers a recorded Blob whose upload failed and is kept in RAM.
  const updateOwner = `proof:${entryId}`;
  useLayoutEffect(() => registerUpdateBlocker(updateOwner, () => Boolean(
    cameraRequestRef.current || hasPendingUploads() ||
    (streamRef.current?.getTracks() || []).some(track => track.readyState === "live") ||
    (recordingRef.current && !videoSavedRef.current) ||
    videoUploadPromiseRef.current || photoUploadPromiseRef.current || noBookSavePromiseRef.current ||
    (videoOverrideOpen && videoOverrideReason.trim() && !videoOverrideSavedRef.current) ||
    (bookOverrideOpen && bookOverrideReason.trim() && !bookOverrideSavedRef.current)
  )), [updateOwner, enableVideo, enableBook, recState, photoFile, photoState, noBookAtLocation, noBookStatus,
    videoOverrideOpen, videoOverrideReason, videoOverrideStatus, bookOverrideOpen,
    bookOverrideReason, bookOverrideStatus]);

  useImperativeHandle(ref, () => ({
    hasPendingUploads,
    hasVerifiedVideo() {
      return videoSavedRef.current && !integrityWarningRef.current;
    },
    hasVerifiedPhoto() {
      return photoSavedRef.current;
    },
    // Online clock-out accepts only verified proof or a persisted, auditable
    // alternative. The exception remains visibly flagged for manager review.
    hasAcceptedVideoProof() {
      return (videoSavedRef.current && !integrityWarningRef.current) || videoOverrideSavedRef.current;
    },
    hasAcceptedBookProof() {
      return photoSavedRef.current || noBookSavedRef.current || bookOverrideSavedRef.current;
    },
    hasStartedVideo() {
      return recState !== "idle" || !!recordingRef.current;
    },
    hasUnsavedRecording() {
      // Offline clock-out can defer uploads, but leaving this screen
      // can lose its unsaved camera Blob; keep it available for Retry.
      return !!recordingRef.current && !videoSavedRef.current;
    },
    waitForUploads() {
      if (!hasPendingUploads()) return Promise.resolve();
      return new Promise((resolve) => waitersRef.current.push(resolve));
    },
  }));

  async function startRecording() {
    cameraRequestRef.current = true;
    clearTimeout(deadlineTimerRef.current);
    stopRequestedRef.current = false;
    setVideoError("");
    integrityWarningRef.current = "";
    setVideoIntegrityWarning("");
    setUploadFailed(false);
    setVideoSaved(false);
    videoSavedRef.current = false;
    videoPathRef.current = "";
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 854 },
          height: { ideal: 480 },
        },
        audio: true,
      });
      streamRef.current = stream;

      // Verify the stream actually has a live video track before going further.
      const videoTracks = stream.getVideoTracks();
      if (!videoTracks.length || videoTracks[0].readyState !== "live") {
        try { stream.getTracks().forEach((t) => t.stop()); } catch {}
        throw new Error("Camera opened but no video is coming through. Check that no other app is using the camera and try again.");
      }

      // Restore WebM-first on Android and prefer supported WebM on Apple:
      // MP4-first caused video to stop after 23–35 seconds while audio ran.
      // Require both MediaRecorder capture and native playback support.
      const probeVideo = document.createElement("video");
      const mimeType = chooseRecorderMimeType({
        isIOS: isiOS,
        isSupported: (type) => window.MediaRecorder.isTypeSupported(type),
        canPlay: (type) => !!probeVideo.canPlayType(type),
      });
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 320000,
        audioBitsPerSecond: 24000,
      });
      recorderRef.current = recorder;
      // Store the format actually selected by MediaRecorder, not only the
      // requested one; incorrect content types can yield black playback.
      mimeRef.current = recorder.mimeType || mimeType || "";
      chunksRef.current = [];
      activeMsRef.current = 0;
      stopRequestedRef.current = false;
      setRecSeconds(0);

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        clearTimeout(deadlineTimerRef.current);
        clearInterval(timerRef.current);
        const actualMime = recorder.mimeType || chunksRef.current[0]?.type || mimeRef.current || "video/webm";
        mimeRef.current = actualMime;
        const blob = new Blob(chunksRef.current, { type: actualMime });
        chunksRef.current = [];
        try { streamRef.current?.getTracks().forEach((t) => t.stop()); } catch {}
        if (previewRef.current) previewRef.current.srcObject = null;
        recordingRef.current = blob;
        if (blob.size > MAX_VIDEO_BYTES) {
          setVideoError("Recording exceeds the 500 MB device upload safety limit. Your recording remains on this page; please contact a manager.");
          setRecState("recorded");
          setUploadFailed(true);
          return;
        } // kept for upload; never cleared on failure
        setRecState("recorded");
        // Even a successful upload can have 35s of picture and 5min of
        // audio. Check MP4 track lengths before storing/approving proof.
        void (async () => {
          const result = await inspectRecordedMp4(blob);
          if (result.status === "warning") {
            const videoTime = Math.round(result.videoSeconds || 0);
            const audioTime = Math.round(result.audioSeconds || 0);
            const warning = result.reason === "video-ends-before-audio"
              ? `VIDEO PROOF NEEDS REVIEW: picture track lasts about ${videoTime}s but audio lasts ${audioTime}s. Preserve the file and tell management.`
              : "VIDEO PROOF NEEDS REVIEW: recorded MP4 has no usable video track. Preserve the file and tell management.";
            integrityWarningRef.current = warning;
            setVideoIntegrityWarning(warning);
          }
          // Durable copy FIRST (Dec 12, 2026 correction, restoring the
          // 2026-11-21 rule the restoration had suspended): the
          // recording is written to the on-phone vault before any
          // upload attempt, so closing this page or losing signal can
          // no longer lose it. Removed only when the verified upload
          // below succeeds; the drain effect recovers it on the next
          // mount or reconnect. This persists proof MEDIA only — no
          // punch is ever queued.
          const stored = await vaultPut({
            kind: "video", companyId, entryId, memberId,
            locationId: locationId || null, locationName: locationName || null,
            blob, mime: actualMime,
            durationSeconds: Math.min(MAX_VIDEO_SECONDS, Math.round(activeMsRef.current / 1000)),
            integrityWarning: integrityWarningRef.current || "",
          });
          if (!stored) setVideoError("Device storage failed. This recording is only on this open page; keep it open and retry uploading.");
          else if (!navigator.onLine) setVaultNote("📴 Saved on this phone — it will upload itself when you have signal.");
          // Always upload original immediately after inspection, including
          // damaged evidence, and preserve the Blob for Retry on failure.
          await uploadVideo(blob);
        })();
      };
      recorder.onerror = () => {
        setVideoError("The camera ran into a problem. Try again.");
        setRecState("idle");
      };

      // CRITICAL iOS RULE: no repeating timeslice on iPhone — plain start().
      if (isiOS) recorder.start();
      else recorder.start(3000);

      segStartRef.current = Date.now();
      armAutoStopDeadline();
      setRecState("recording");
    } catch (e) {
      setVideoError(
        e?.name === "NotAllowedError"
          ? "Camera access was blocked. Allow camera access and try again."
          : "Could not start the camera. Try again."
      );
    } finally { cameraRequestRef.current = false; }
  }

  function pauseRecording() {
    const r = recorderRef.current;
    if (!r || r.state !== "recording" || stopRequestedRef.current) return;
    // If a callback is late and the limit has already been reached, finish
    // instead of letting Pause avoid the ten-minute stop.
    const pauseAt = Date.now();
    if (activeMsRef.current + (pauseAt - segStartRef.current) >= MAX_ACTIVE_VIDEO_MS) {
      finishRecording(true);
      return;
    }
    try { r.pause(); } catch (e) {
      setVideoError(e instanceof Error ? e.message : "The recorder could not pause.");
      return;
    }
    clearTimeout(deadlineTimerRef.current);
    clearInterval(timerRef.current);
    activeMsRef.current += pauseAt - segStartRef.current;
    setRecSeconds(Math.min(MAX_VIDEO_SECONDS, Math.floor(activeMsRef.current / 1000)));
    setRecState("paused");
  }

  function resumeRecording() {
    const r = recorderRef.current;
    if (!r || r.state !== "paused" || stopRequestedRef.current) return;
    if (activeMsRef.current >= MAX_ACTIVE_VIDEO_MS) {
      finishRecording(true);
      return;
    }
    // Do NOT call requestData() before resume — especially on iPhone.
    try { r.resume(); } catch (e) {
      setVideoError(e instanceof Error ? e.message : "The recorder could not resume.");
      return;
    }
    segStartRef.current = Date.now();
    armAutoStopDeadline();
    setRecState("recording");
  }

  function finishRecording(autoStop = false) {
    const r = recorderRef.current;
    if (!r || !["recording", "paused"].includes(r.state) || stopRequestedRef.current) return;
    stopRequestedRef.current = true;
    clearTimeout(deadlineTimerRef.current);
    clearInterval(timerRef.current);
    if (r.state === "recording") activeMsRef.current += Date.now() - segStartRef.current;
    if (autoStop || activeMsRef.current >= MAX_ACTIVE_VIDEO_MS) {
      setRecSeconds(MAX_VIDEO_SECONDS);
    } else {
      setRecSeconds(Math.min(MAX_VIDEO_SECONDS, Math.floor(activeMsRef.current / 1000)));
    }
    setRecState("finishing");
    setVideoError("");
    // onstop assembles the original Blob and AUTOMATICALLY calls uploadVideo.
    // Do NOT call requestData() before stop — especially on iPhone.
    try { r.stop(); } catch (e) {
      stopRequestedRef.current = false;
      setRecState(r.state === "paused" ? "paused" : "recording");
      setVideoError(e instanceof Error ? e.message : "Could not finish the recording. Tap Finish & save again.");
      if (r.state === "recording") armAutoStopDeadline();
    }
  }

  function discardRecording() {
    clearTimeout(deadlineTimerRef.current);
    clearInterval(timerRef.current);
    stopRequestedRef.current = false;
    recordingRef.current = null;
    videoPathRef.current = "";
    videoSavedRef.current = false;
    setRecState("idle");
    setRecSeconds(0);
    setUploadProgress(0);
    setUploadFailed(false);
    setVideoError("");
    integrityWarningRef.current = "";
    setVideoIntegrityWarning("");
  }

  async function uploadTusFile(file, path, session, onPercent) {
    // Per-object TUS resumable transfer; each part is < 50 MB.
    const endpoint = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable`;
    await new Promise(async (resolve, reject) => {
      let lastProgressAt = Date.now();
      let settled = false;
      let watchdog = null;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        if (watchdog) clearInterval(watchdog);
        fn(value);
      };
      const upload = new tus.Upload(file, {
        endpoint,
        chunkSize: TUS_CHUNK_BYTES,
        retryDelays: [0, 1000, 3000, 5000, 10000, 20000],
        removeFingerprintOnSuccess: true,
        metadata: {
          bucketName: "shift-videos",
          objectName: path,
          contentType: file.type || "application/octet-stream",
        },
        headers: {
          authorization: `Bearer ${session.access_token}`,
          apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        },
        onError: (err) => finish(reject, err),
        onProgress: (up, total) => { lastProgressAt = Date.now(); onPercent(total ? up / total : 0); },
        onSuccess: () => finish(resolve),
      });
      // Stall watchdog: no-progress for UPLOAD_STALL_MS aborts the
      // upload and rejects — the failure is visible and the recording
      // stays on screen for Retry, which resumes from the last
      // server-confirmed offset (tus keeps the fingerprint unless the
      // upload succeeded). This promise can no longer hang forever.
      watchdog = setInterval(() => {
        if (Date.now() - lastProgressAt < UPLOAD_STALL_MS) return;
        try { void upload.abort(true); } catch { /* already gone */ }
        finish(reject, new Error("The upload stalled — no data moved for 30 seconds. Your recording is kept on this screen; tap Retry to resume where it stopped."));
      }, 5000);
      tusUploadRef.current = upload;
      try {
        const previous = await upload.findPreviousUploads();
        if (previous.length) upload.resumeFromPreviousUpload(previous[0]);
      } catch (err) {
        console.warn("Upload resume lookup unavailable", err);
      }
      upload.start();
    });
  }

  async function uploadVideo(blob) {
    // Guard against double clicks causing duplicate rows or uploads.
    if (videoUploadPromiseRef.current || videoSavedRef.current) return;
    const b = blob || recordingRef.current;
    if (!b) {
      setVideoError("No saved recording is available on this page.");
      return;
    }
    const task = (async () => {
      setRecState("uploading");
      setUploadProgress(0);
      setUploadFailed(false);
      setVideoError("");
      try {
        const sb = supabase();
        const { data: { session } } = await sb.auth.getSession();
        if (!session) throw new Error("You're signed out. Sign back in and retry the upload.");
        if (b.size > MAX_VIDEO_BYTES) throw new Error("This recording exceeds the device upload safety limit. Ask your manager for help.");

        const ext = extForMime(mimeRef.current || b.type);
        // Private Backblaze is primary only after the independently gated
        // WorkTeams rollout. Any B2 failure automatically returns to the
        // existing resumable Supabase upload without employee intervention.
        let b2Path = null;
        try {
          b2Path = await uploadWorkTeamsB2Video({
            file: b, session, companyId, entryId,
            onProgress: fraction => setUploadProgress(Math.min(0.98,fraction)),
          });
        } catch (primaryError) {
          console.warn("Primary WorkTeams media storage unavailable; using backup.", primaryError);
          setUploadProgress(0);
        }
        const multipart = b.size > VIDEO_PART_BYTES;
        if (b2Path) {
          videoPathRef.current = b2Path;
        } else if (!videoPathRef.current || !videoPathRef.current.startsWith(companyId + "/" + entryId + "/")) {
          videoPathRef.current = `${companyId}/${entryId}/walkthrough-${Date.now()}.${ext}${multipart ? ".parts.json" : ""}`;
        }
        const path = videoPathRef.current;

        if (b2Path) {
          // The B2 server already verified all part sizes and saved a signed
          // index in Supabase. Do not re-upload the recording to Supabase.
        } else if (multipart) {
          const base = path.slice(0, -".parts.json".length);
          const count = Math.ceil(b.size / VIDEO_PART_BYTES);
          const parts = [];
          for (let index = 0; index < count; index++) {
            const start = index * VIDEO_PART_BYTES;
            const end = Math.min(b.size, start + VIDEO_PART_BYTES);
            const objectPath = `${base}.part-${String(index).padStart(3, "0")}.bin`;
            const piece = b.slice(start, end, "application/octet-stream");
            // Safe retry after the part has completed but a later step failed.
            const { data: existing } = await sb.storage.from("shift-videos").info(objectPath);
            if (Number(existing?.size) !== piece.size) {
              await uploadTusFile(piece, objectPath, session, (p) =>
                setUploadProgress(Math.min(0.98, ((start + piece.size * p) / b.size) * 0.98))
              );
            }
            parts.push(objectPath);
            setUploadProgress(Math.min(0.98, (end / b.size) * 0.98));
          }
          const manifest = JSON.stringify({
            kind: "workteams-walkthrough-parts", version: 1,
            mimeType: (mimeRef.current || b.type || "video/mp4").toLowerCase().includes("mp4") ? "video/mp4" : "video/webm",
            bytes: b.size, parts,
          });
          const { error: manifestError } = await sb.storage.from("shift-videos").upload(
            path, new Blob([manifest], { type: "application/json" }),
            { contentType: "application/json", upsert: false }
          );
          if (manifestError) {
            const { data: oldManifest, error: readError } = await sb.storage.from("shift-videos").download(path);
            if (readError || !oldManifest || (await oldManifest.text()) !== manifest) {
              throw new Error("Couldn't finalize walkthrough upload: " + manifestError.message);
            }
          }
        } else {
          const { data: existing } = await sb.storage.from("shift-videos").info(path);
          if (Number(existing?.size) !== b.size) {
            await uploadTusFile(b, path, session, setUploadProgress);
          }
        }

        const { data: existingRow, error: existingError } = await sb.from("shift_videos")
          .select("id").eq("company_id", companyId).eq("time_entry_id", entryId)
          .eq("video_url", path).limit(1).maybeSingle();
        if (existingError) throw new Error("Could not verify the video record: " + existingError.message);
        if (!existingRow) {
          const { error: dbErr } = await sb.from("shift_videos").insert({
            company_id: companyId,
            member_id: memberId,
            location_id: locationId || null,
            time_entry_id: entryId,
            video_url: path,
            duration_seconds: Math.min(MAX_VIDEO_SECONDS, Math.round(activeMsRef.current / 1000)),
            file_size_bytes: b.size,
            notes: integrityWarningRef.current || null,
          });
          if (dbErr) throw new Error("The video uploaded but couldn't be listed: " + dbErr.message);
        }

        // An upload progress bar reaching 100% is NOT proof that the recording
        // is saved. Confirm both the private storage object and the linked
        // database row before showing the green Uploaded message.
        const [{ data: verifiedObject, error: objectError }, { data: verifiedRow, error: rowError }] =
          await Promise.all([
            sb.storage.from("shift-videos").info(path),
            sb.from("shift_videos").select("id,video_url,time_entry_id,file_size_bytes")
              .eq("company_id", companyId)
              .eq("member_id", memberId)
              .eq("time_entry_id", entryId)
              .eq("video_url", path)
              .limit(1).maybeSingle(),
          ]);
        if (objectError || !verifiedObject) {
          throw new Error("The video upload could not be verified in storage. Please tap Retry.");
        }
        if (rowError || !verifiedRow || Number(verifiedRow.file_size_bytes) !== b.size) {
          throw new Error("The video is in storage, but it is missing from your shift's saved videos. Tap Retry.");
        }

        if (!integrityWarningRef.current) try {
          await fetch("/api/time/clock-out/proof", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${session.access_token}`,
            },
            body: JSON.stringify({ companyId, entryId, kind: "walkthrough", storagePath: path }),
          });
        } catch (err) {
          console.warn("Proof attachment retry may be needed", err);
        }

        if (integrityWarningRef.current) {
          // Storage success preserves the suspect original for management;
          // it does not make a damaged picture track completed proof.
          setVideoError(integrityWarningRef.current);
          setVideoSaved(false); videoSavedRef.current=false;
          setRecState("recorded"); setUploadFailed(true);
          return;
        }
        recordingRef.current = null;
        void vaultRemove(entryId, "video");
        videoSavedRef.current = true;
        setVideoSaved(true);
        setRecState("uploaded");
        setUploadProgress(1);
        setDone(true);
        if (!integrityWarningRef.current) onProofUploaded?.(entryId);
      } catch (err) {
        // A local video remains available for Retry as long as this page stays open.
        setUploadFailed(true);
        setRecState("recorded");
        setVideoError(err instanceof Error ? err.message : "Upload failed. Tap Retry.");
      } finally {
        notifyWaiters();
      }
    })();
    videoUploadPromiseRef.current = task;
    try { await task; } finally {
      videoUploadPromiseRef.current = null;
    }
  }

  function retryVideoUpload() {
    const b = recordingRef.current;
    if (!b) {
      setVideoError("The recording is no longer available. Please re-record.");
      setRecState("idle");
      return;
    }
    uploadVideo(b);
  }

  async function saveNoBookReport() {
    if (noBookSavedRef.current) return;
    if (noBookSavePromiseRef.current) return noBookSavePromiseRef.current;
    const task = (async () => {
      setNoBookStatus("saving");
      setNoBookError("");
      try {
        const sb = supabase();
        // Reuse a report for the same authenticated member + time entry when
        // Retry is tapped. Never create duplicate manager notes.
        const query = () => sb.from("comm_book").select("id")
          .eq("company_id", companyId)
          .eq("member_id", memberId)
          .eq("time_entry_id", entryId)
          .eq("category", "note")
          .eq("message", NO_COMMUNICATION_BOOK_NOTE)
          .is("photo_url", null).limit(1).maybeSingle();
        const { data: existing, error: findError } = await query();
        if (findError) throw new Error("Could not check the no-book report: " + findError.message);
        if (!existing) {
          const { error: insertError } = await sb.from("comm_book").insert({
            company_id: companyId,
            member_id: memberId,
            time_entry_id: entryId,
            location_id: locationId || null,
            category: "note",
            message: NO_COMMUNICATION_BOOK_NOTE,
            photo_url: null,
          });
          if (insertError) throw new Error("Could not save the no-book report: " + insertError.message);
        }
        // Read-back is required; do not pretend this is saved merely because
        // the checkbox was checked.
        const { data: saved, error: checkError } = await query();
        if (checkError || !saved) throw new Error("No-book report could not be verified. Tap Retry report.");
        noBookSavedRef.current = true;
        setNoBookStatus("saved");
        setDone(true);
        onProofUploaded?.(entryId);
      } catch (err) {
        setNoBookStatus("error");
        setNoBookError(err instanceof Error ? err.message : "Could not report no book. Tap Retry report.");
      } finally {
        notifyWaiters();
      }
    })();
    noBookSavePromiseRef.current = task;
    try { await task; } finally { noBookSavePromiseRef.current = null; }
  }

  // Employee override: persist "I can't upload this" + a REQUIRED reason.
  // The server derives company/member/location from the entry and flags the
  // time entry; the completion API then accepts this row for that kind.
  async function saveProofOverride(kind) {
    const isVideo = kind === "walkthrough";
    const reason = (isVideo ? videoOverrideReason : bookOverrideReason).trim();
    const setStatus = isVideo ? setVideoOverrideStatus : setBookOverrideStatus;
    const setError = isVideo ? setVideoOverrideError : setBookOverrideError;
    if (!reason) {
      setError("Write the reason you can't upload this — your manager will see it.");
      setStatus("error");
      return;
    }
    overrideSavingRef.current += 1;
    setStatus("saving");
    setError("");
    try {
      const sb = supabase();
      const { data: { session } } = await sb.auth.getSession();
      if (!session) throw new Error("You're signed out. Sign back in and retry.");
      const res = await fetch("/api/time/clock-out/override", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ companyId, entryId, kind, reason }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not save the override. Tap Retry.");
      if (isVideo) videoOverrideSavedRef.current = true;
      else bookOverrideSavedRef.current = true;
      setStatus("saved");
      setDone(true);
      onProofUploaded?.(entryId);
    } catch (err) {
      setStatus("error");
      setError(err instanceof Error ? err.message : "Could not save the override. Tap Retry.");
    } finally {
      overrideSavingRef.current = Math.max(0, overrideSavingRef.current - 1);
      notifyWaiters();
    }
  }

  // The per-kind override control shown at the proof step when that proof
  // is required but the employee genuinely cannot upload it.
  function renderProofOverride(kind) {
    const isVideo = kind === "walkthrough";
    const open = isVideo ? videoOverrideOpen : bookOverrideOpen;
    const setOpen = isVideo ? setVideoOverrideOpen : setBookOverrideOpen;
    const reason = isVideo ? videoOverrideReason : bookOverrideReason;
    const setReason = isVideo ? setVideoOverrideReason : setBookOverrideReason;
    const status = isVideo ? videoOverrideStatus : bookOverrideStatus;
    const error = isVideo ? videoOverrideError : bookOverrideError;
    const label = isVideo ? "walkthrough video" : "book photo";
    if (status === "saved") {
      return (
        <div style={{ marginTop: 10, padding: "10px", background: "#fff4e5", border: "1px solid #e0a458", borderRadius: 8 }}>
          <strong>⚠ Override saved — no {label} for this shift.</strong>
          <p style={{ margin: "4px 0 0", fontSize: "0.88rem" }}>
            Reason your manager will see: “{reason.trim()}”
          </p>
        </div>
      );
    }
    return (
      <div style={{ marginTop: 10 }}>
        {!open ? (
          <button type="button" onClick={() => setOpen(true)}
            style={{ width: "100%", padding: "12px", fontWeight: 700, background: "#fff4e5", border: "1px solid #e0a458", borderRadius: 8 }}>
            ⚠ I can&apos;t upload this {label}
          </button>
        ) : (
          <div style={{ padding: "10px", border: "1px solid #e0a458", borderRadius: 8, background: "#fffaf2" }}>
            <label style={{ display: "block", fontWeight: 700, marginBottom: 6 }}>
              Why can&apos;t you upload the {label}? (required — your manager will see this)
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                maxLength={1000}
                placeholder="e.g. No signal at this location — upload keeps failing"
                style={{ width: "100%", marginTop: 6, padding: "10px", borderRadius: 8, border: "1px solid var(--border)", fontSize: "1rem" }}
              />
            </label>
            {error && <p role="alert" style={{ color: "var(--danger)", margin: "4px 0" }}>{error}</p>}
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" disabled={status === "saving" || !reason.trim()}
                onClick={() => void saveProofOverride(kind)}
                style={{ flex: 1, padding: "12px", fontWeight: 700 }}>
                {status === "saving" ? "Saving…" : "Save override reason"}
              </button>
              <button type="button" onClick={() => setOpen(false)} style={{ padding: "12px" }}>
                Cancel
              </button>
            </div>
            <p style={{ color: "var(--muted)", fontSize: "0.82rem", margin: "6px 0 0" }}>
              Only use this when you truly can&apos;t upload. The shift is flagged for your manager.
            </p>
          </div>
        )}
      </div>
    );
  }

  function handleNoBookChange(checked) {
    if (!checked) {
      if (noBookSavedRef.current || noBookSavePromiseRef.current) return;
      noBookSelectedRef.current = false;
      setNoBookAtLocation(false);
      setNoBookStatus("idle");
      setNoBookError("");
      return;
    }
    if (photoState === "uploading" || photoSavedRef.current) return;
    noBookSelectedRef.current = true;
    setNoBookAtLocation(true);
    setPhotoFile(null);
    setPhotoState("idle");
    setPhotoError("");
    void saveNoBookReport();
  }

  function handlePhotoFile(f) {
    if (noBookSelectedRef.current) return;
    setPhotoError("");
    photoSavedRef.current = false;
    if (!f) return;
    if (!f.type.startsWith("image/")) { setPhotoError("Please choose a photo."); return; }
    setPhotoFile(f);
    setPhotoState("ready");
    // Durable copy first (Dec 12, 2026 correction — same rule as the
    // video): the photo lives in the on-phone vault until its verified
    // upload succeeds, so an app close cannot lose it.
    void vaultPut({
      kind: "photo", companyId, entryId, memberId,
      locationId: locationId || null, locationName: locationName || null,
      blob: f, mime: f.type || "", fileName: f.name || "book-photo.jpg",
    }).then((stored) => {
      if (!stored) setPhotoError("Device storage failed. This photo is only on this open page; keep it open and retry uploading.");
      else if (!navigator.onLine) setVaultNote("📴 Saved on this phone — it will upload itself when you have signal.");
      return uploadPhoto(f);
    });
  }

  async function uploadPhoto(f) {
    if (noBookSelectedRef.current) return;
    const file = f || photoFile;
    if (!file) return;
    setPhotoState("uploading");
    setPhotoProgress(0);
    setPhotoError("");
    try {
      const sb = supabase();
      const { data: { session } } = await sb.auth.getSession();
      if (!session) throw new Error("You're signed out. Sign back in and retry.");
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer()))).map(v=>v.toString(16).padStart(2,"0")).join("");
      const path = `${companyId}/${entryId}/book-${digest}.${ext}`;
      const { error: upErr } = await sb.storage.from("inspection-photos").upload(path, file);
      if (upErr && !/already exists|duplicate/i.test(upErr.message)) throw new Error("Photo upload failed. Tap Retry.");
      const {data: object,error: objectError}=await sb.storage.from("inspection-photos").info(path);
      if(objectError || Number(object?.size)!==file.size)throw new Error("Photo storage could not be verified. The original remains saved for retry.");
      setPhotoProgress(1);

      const receipt=()=>sb.from("comm_book").select("id,photo_url").eq("company_id",companyId).eq("member_id",memberId).eq("time_entry_id",entryId).eq("photo_url",path).limit(1).maybeSingle();
      const existing=await receipt();if(existing.error)throw existing.error;
      if(!existing.data){
      const { error: dbErr } = await sb.from("comm_book").insert({
        company_id: companyId,
        member_id: memberId,
        location_id: locationId || null,
        time_entry_id: entryId,
        category: "note",
        message: `End-of-shift book photo${locationName ? ` — ${locationName}` : ""}`,
        photo_url: path,
      });
      if (dbErr) throw dbErr;
      }
      const linked=await receipt();if(linked.error||linked.data?.photo_url!==path)throw new Error("Photo shift association is not confirmed. The original remains saved for retry.");

      {
        const attached=await fetch("/api/time/clock-out/proof", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ companyId, entryId, kind: "book", storagePath: path }),
        });
        if(!attached.ok)throw new Error("Photo proof receipt is pending. The original remains saved for retry.");
      }

      await vaultRemove(entryId, "photo");
      photoSavedRef.current = true;
      setPhotoState("uploaded");
      setDone(true);
      onProofUploaded?.(entryId);
      notifyWaiters();
    } catch (e) {
      setPhotoState("ready"); // keep the file so Retry never forces a retake
      setPhotoError(e instanceof Error ? e.message : "Photo upload failed. Tap Retry.");
      notifyWaiters();
    }
  }

  // Vault drain: when this proof section opens (or the phone comes
  // back online) and the vault holds media for THIS entry that never
  // finished uploading, restore it and run it through the same upload
  // path a fresh capture uses. Nothing here replaces a fresh
  // recording: it only acts when no in-page capture exists.
  const drainAttemptedRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    async function drainVault() {
      if (!entryId) return;
      try {
        if (enableVideo && !videoSavedRef.current && !recordingRef.current) {
          const item = await vaultGet(entryId, "video");
          if (!cancelled && item?.blob && !recordingRef.current && !streamRef.current && !videoSavedRef.current) {
            mimeRef.current = item.mime || item.blob.type || "";
            activeMsRef.current = (item.durationSeconds || 0) * 1000;
            integrityWarningRef.current = item.integrityWarning || "";
            if (item.integrityWarning) setVideoIntegrityWarning(item.integrityWarning);
            recordingRef.current = item.blob;
            setRecState("recorded");
            setVaultNote("📴 This recording was saved on this phone — uploading it now if you have signal.");
            if (typeof navigator === "undefined" || navigator.onLine) {
              await uploadVideo(item.blob);
              if (!cancelled) setVaultNote("");
            }
          }
        }
        if (enableBook && !photoSavedRef.current && !noBookSelectedRef.current) {
          const item = await vaultGet(entryId, "photo");
          if (!cancelled && item?.blob) {
            const file = new File([item.blob], item.fileName || "book-photo.jpg", { type: item.mime || item.blob.type || "image/jpeg" });
            setPhotoFile(file);
            setPhotoState("ready");
            setVaultNote("📴 This book photo was saved on this phone — uploading it now if you have signal.");
            if (typeof navigator === "undefined" || navigator.onLine) {
              await uploadPhoto(file);
              if (!cancelled) setVaultNote("");
            }
          }
        }
      } catch { /* the vault is best-effort; the in-page paths still apply */ }
    }
    if (!drainAttemptedRef.current) {
      drainAttemptedRef.current = true;
      void drainVault();
    }
    const onOnline = () => void drainVault();
    window.addEventListener("online", onOnline);
    return () => { cancelled = true; window.removeEventListener("online", onOnline); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryId]);

  return (
    <div data-wt-update-managed={updateOwner}>
      {vaultNote && (
        <p role="status" style={{ background: "#fff7e0", border: "1px solid #d9a400", borderRadius: 8, padding: "10px 14px", fontWeight: 700 }}>
          {vaultNote}
        </p>
      )}
      {enableVideo && (
      <>
      {/* ---- Walkthrough video ---- */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ fontWeight: 800, marginBottom: 6 }}>
          📹 End-of-shift walkthrough
          {requireVideo && (
            <span style={{ marginLeft: 8, fontSize: "0.78rem", background: "#b3261e", color: "#fff", borderRadius: 999, padding: "2px 10px", verticalAlign: "middle" }}>
              REQUIRED
            </span>
          )}
        </div>

        {recState === "idle" && (
          <button onClick={startRecording} style={{ width: "100%", padding: "14px", fontSize: "1rem", fontWeight: 700 }}>
            🎥 Record live walkthrough
          </button>
        )}

        {(recState === "recording" || recState === "paused") && (
          <div>
            <video ref={previewRef} muted playsInline autoPlay
              style={{ width: "100%", borderRadius: 8, background: "#000", maxHeight: 220, minHeight: 160 }} />
            <p style={{ fontWeight: 800, fontSize: "1.2rem", margin: "8px 0", textAlign: "center" }}>
              {recState === "paused" ? "⏸ Paused — " : "🔴 Recording — "}
              {fmtTime(recSeconds)} / {fmtTime(MAX_VIDEO_SECONDS)}
            </p>
            <p style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
              Automatically stops and starts uploading at 10 minutes of recording. Paused time does not count.
            </p>
            <div style={{ display: "flex", gap: 8 }}>
              {recState === "recording"
                ? <button onClick={pauseRecording} style={{ flex: 1, padding: "12px" }}>⏸ Pause</button>
                : <button onClick={resumeRecording} style={{ flex: 1, padding: "12px" }}>▶ Resume</button>}
              <button onClick={() => finishRecording(false)}
                style={{ flex: 2, padding: "12px", fontWeight: 700, background: "#28704a", color: "#fff" }}>
                ✅ Finish &amp; save
              </button>
            </div>
          </div>
        )}

        {recState === "finishing" && (
          <p role="status" style={{ fontWeight: 700 }}>
            Ten-minute limit reached or Finish pressed — stopping recording and starting upload automatically…
          </p>
        )}

        {recState === "recorded" && (
          <div>
            <p style={{ fontWeight: 700 }}>Walkthrough captured ({fmtTime(recSeconds)}) — not uploaded yet</p>
            {uploadFailed ? (
              <div>
                {videoError && <p style={{ color: "var(--danger)" }}>{videoError}</p>}
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={retryVideoUpload} style={{ flex: 1, padding: "12px", fontWeight: 700 }}>
                    🔁 Retry upload
                  </button>
                  <button onClick={discardRecording} style={{ padding: "12px", color: "var(--danger)" }}>
                    Discard
                  </button>
                </div>
              </div>
            ) : (
              <p style={{ color: "var(--muted)" }}>Preparing upload…</p>
            )}
          </div>
        )}

        {recState === "uploading" && (
          <div>
            <p style={{ margin: "0 0 6px", fontWeight: 700 }}>
              ⬆ Uploading walkthrough… {Math.round(uploadProgress * 100)}%
            </p>
            <div style={{ background: "var(--border)", borderRadius: 8, height: 14, overflow: "hidden" }}>
              <div style={{ width: `${Math.round(uploadProgress * 100)}%`, height: "100%", background: "var(--primary)" }} />
            </div>
            <p style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
              Recording stopped automatically at 10 minutes, or when you pressed Finish. Keep this screen open until upload is verified. Offline finishing time can still be saved; online clock-out requires completed proof.
            </p>
          </div>
        )}

        {recState === "uploaded" && videoSaved && (
          <div style={{ padding: "10px", background: videoIntegrityWarning ? "#fff4e5" : "#e6f4ea", borderRadius: 8, textAlign: "center" }}>
            {videoIntegrityWarning ? "⚠️ Video stored but NOT approved as complete video proof." :
              "✅ Walkthrough uploaded and verified in storage (playback still needs checking)."}
            {locationName ? ` — ${locationName}` : ""}
            {videoIntegrityWarning && <p role="alert" style={{ color: "#9b2d15", fontWeight: 700 }}>{videoIntegrityWarning}</p>}
            <br />
            <button onClick={discardRecording} style={{ marginTop: 8, fontSize: "0.88rem" }}>
              Record another
            </button>
          </div>
        )}

        {videoError && recState !== "recorded" && (
          <p style={{ color: "var(--danger)" }}>{videoError}</p>
        )}
        {requireVideo && !videoSaved && (recState === "idle" || recState === "recorded") &&
          renderProofOverride("walkthrough")}
        {locationName && recState === "idle" && (
          <p style={{ color: "var(--muted)", fontSize: "0.82rem", margin: "6px 0 0", textAlign: "center" }}>
            Tagged to {locationName} · up to 10 min
          </p>
        )}
      </div>
      </>
      )}

      {enableBook && (
      <>
      {/* ---- Communication Book proof ---- */}
      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
        <div style={{ fontWeight: 800, marginBottom: 4 }}>
          📷 Communication book
          {requireBook && (
            <span style={{ marginLeft: 8, fontSize: "0.78rem", background: "#b3261e", color: "#fff", borderRadius: 999, padding: "2px 10px", verticalAlign: "middle" }}>
              REQUIRED
            </span>
          )}
        </div>
        <p style={{ color: "var(--muted)", fontSize: "0.85rem", margin: "0 0 8px" }}>
          If this location has a communication book, take its photo. If there is no book, report it instead — no photo is needed.
        </p>
        <label style={{ display: "flex", gap: 10, alignItems: "center", padding: "12px 10px", border: "1px solid var(--border)", borderRadius: 8, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={noBookAtLocation}
            onChange={(e) => handleNoBookChange(e.target.checked)}
            disabled={photoState === "uploading" || photoSavedRef.current || noBookStatus === "saving" || noBookStatus === "saved"}
            style={{ width: 22, height: 22, flexShrink: 0 }}
          />
          <strong>No communication book at this location — no photo required</strong>
        </label>
        {noBookAtLocation ? (
          <div style={{ marginTop: 10 }}>
            {noBookStatus === "saving" && (
              <p role="status">Saving no-book report for management… You may still clock out.</p>
            )}
            {noBookStatus === "saved" && (
              <p role="status" style={{ color: "var(--primary)", fontWeight: 700 }}>
                ✓ No communication book reported and saved for this shift. Photo not required.
              </p>
            )}
            {noBookStatus === "error" && (
              <div role="alert">
                <p style={{ color: "var(--danger)" }}>{noBookError}</p>
                <button type="button" onClick={() => void saveNoBookReport()}>
                  🔁 Retry no-book report
                </button>
                <p style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
                  Clock-out time is independent. The report must be saved to finish required proof.
                </p>
              </div>
            )}
          </div>
        ) : (
          <div style={{ marginTop: 12 }}>
            {photoError && <p style={{ color: "var(--danger)" }}>{photoError}</p>}
            <input ref={photoRef} type="file" accept="image/*" capture="environment"
              style={{ display: "none" }}
              onChange={(e) => handlePhotoFile(e.target.files?.[0] || null)} />
            {photoState === "idle" && (
              <button type="button" onClick={() => photoRef.current?.click()}
                style={{ width: "100%", padding: "14px", fontSize: "1rem", fontWeight: 700 }}>
                📷 Take book photo
              </button>
            )}
            {photoState === "ready" && (
              <div>
                <p style={{ fontWeight: 700 }}>✓ Book photo ready</p>
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="button" onClick={() => void uploadPhoto()} style={{ flex: 1, padding: "12px", fontWeight: 700 }}>
                    🔁 Retry upload
                  </button>
                  <button type="button" onClick={() => photoRef.current?.click()} style={{ padding: "12px" }}>
                    Retake
                  </button>
                </div>
              </div>
            )}
            {photoState === "uploading" && <p style={{ fontWeight: 700 }}>⬆ Uploading photo…</p>}
            {photoState === "uploaded" && (
              <div style={{ padding: "10px", background: "#e6f4ea", borderRadius: 8, textAlign: "center" }}>
                ✅ Book photo uploaded
                <div>
                  <button type="button" onClick={() => { setPhotoFile(null); setPhotoState("idle"); }}
                    style={{ marginTop: 8, fontSize: "0.88rem" }}>
                    Take another
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {requireBook && photoState !== "uploaded" && !noBookAtLocation &&
          renderProofOverride("book")}
      </div>
      </>
      )}

      {done && !hasPendingUploads() && (
        <p style={{ color: "var(--muted)", fontSize: "0.85rem", marginTop: 10, textAlign: "center" }}>
          {requireVideo && !videoSaved
            ? "Walkthrough video still required. A book photo only counts toward the Communication Book."
            : requireBook && photoState !== "uploaded"
              ? "Check the Communication Book requirement before clocking out."
              : "Upload saved. Check the requirements for this shift before clocking out."}
        </p>
      )}
    </div>
  );
});

export default EndShiftProof;
