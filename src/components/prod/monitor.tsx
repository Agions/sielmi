/**
 * sielmi v1.3.0 · CinemaMonitor · 居中专业视听监看台 (全景虚拟时钟与叠层播放引擎)
 *
 * 核心升级:
 * - 9:16 短剧竖屏 / 16:9 影视长剧 / 1:1 社交方形 一键构图切换 (Aspect Ratio Switcher)
 * - 抖音 / TikTok 微短剧防遮挡交互安全区网格 (Title & Interaction Safe Zone Grid)
 * - 原生 <video> 真实播放/暂停控制与虚拟时间线无缝 seek 同步
 * - 倍速播放支持 (0.75x / 1.0x / 1.25x / 1.5x / 2.0x) 与音画锁步
 * - 分镜切片区间指示与跨片段平滑切镜
 * - 60fps 实时 CSS 花字字幕叠层 (4 套短剧专业花字预设所见即所得)
 * - 旁白与 BGM 动态闪避混音 (AI 旁白播音时 BGM 自动下压 -15dB)
 * - 悬浮时间码、帧分辨率与场景切片胶囊
 * - 电影级内嵌音频频谱仪 (AudioVisualizerCanvas)
 *
 * @author Agions
 * @copyright (c) 2026 sielmi. All rights reserved.
 */

import { memo, useRef, useEffect, useMemo, useState } from "react";
import { assetsIpc, convertFileSrc } from "@sielmi/ipc";
import { showActionableError } from "../../utils/toast";
import { playbackClock } from "@sielmi/core";
import { formatTime } from "@sielmi/utils";
import { toast } from "sonner";
import {
  IconFilm,
  IconMic,
  IconPause,
  IconPlay,
  IconShield,
  IconWave,
  IconZap,
} from "@sielmi/ui";
import { AudioVisualizerCanvas } from "./visual";
import type { SubtitleStyleKind } from "@sielmi/core";

export type SubtitleStylePreset = SubtitleStyleKind;

export type AspectRatioKind = "9:16" | "16:9" | "1:1";

interface CinemaMonitorProps {
  hasUploadedVideo: boolean;
  mediaPath: string | null;
  voiceAudioPath?: string | null;
  voiceDuration?: number;
  bgmAudioPath?: string | null;
  bgmVolume?: number;
  bgmDuckingLevel?: number;
  enableAudioDucking?: boolean;
  isPlaying: boolean;
  currentTime: number;
  duration?: number;
  sceneCuts?: number[];
  subtitles?: { id: string; text: string; start: number; duration: number }[];
  subtitleStyle?: SubtitleStylePreset;
  onTogglePlay: () => void;
  onImportVideo: () => void;
  onTimeUpdate?: (currentTime: number) => void;
  onDurationChange?: (duration: number) => void;
  onEnded?: () => void;
}

function getSubtitleClass(style?: SubtitleStylePreset): string {
  switch (style) {
    case "yellow_black":
      return "text-yellow-300 font-black text-xs sm:text-sm drop-shadow-[0_2px_4px_rgba(0,0,0,1)] [text-shadow:_1px_1px_0_#000,_-1px_-1px_0_#000,_1px_-1px_0_#000,_-1px_1px_0_#000]";
    case "retro_red":
      return "text-white font-black text-xs sm:text-sm bg-red-600/90 px-2 py-0.5 rounded shadow-lg";
    case "minimal_white":
      return "text-white font-semibold text-xs sm:text-sm drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]";
    case "cinema_amber":
    default:
      return "text-amber-200 font-extrabold text-xs sm:text-sm drop-shadow-[0_2px_8px_rgba(245,158,11,0.7)] [text-shadow:_1px_1px_2px_#000]";
  }
}

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0];

export const CinemaMonitor = memo(function CinemaMonitor({
  hasUploadedVideo,
  mediaPath,
  voiceAudioPath,
  voiceDuration = 0,
  bgmAudioPath,
  bgmVolume = 0.6,
  bgmDuckingLevel = 0.18,
  enableAudioDucking = true,
  isPlaying,
  currentTime,
  duration = 100,
  sceneCuts = [],
  subtitles = [],
  subtitleStyle = "cinema_amber",
  onTogglePlay,
  onImportVideo,
  onTimeUpdate,
  onDurationChange,
  onEnded,
}: CinemaMonitorProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const voiceRef = useRef<HTMLAudioElement | null>(null);
  const bgmRef = useRef<HTMLAudioElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);

  // 订阅高频播放时钟总线，直接驱动时间码 DOM，脱离 React 渲染树
  useEffect(() => {
    return playbackClock.subscribe((nextTime) => {
      if (timecodeRef.current) {
        timecodeRef.current.textContent = `${formatTime(nextTime)} / ${formatTime(duration)}`;
      }
    });
  }, [duration]);

  // 构图比例与短剧安全区状态
  const [aspectRatio, setAspectRatio] = useState<AspectRatioKind>("9:16");
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [videoLoadError, setVideoLoadError] = useState(false);

  // 720p Proxy 代理剪辑与真实波形峰值状态 (P1-3)
  const [proxyPath, setProxyPath] = useState<string | null>(null);
  const [useProxy, setUseProxy] = useState(false);
  const [isGeneratingProxy, setIsGeneratingProxy] = useState(false);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);

  useEffect(() => {
    setProxyPath(null);
    setUseProxy(false);
  }, [mediaPath]);

  useEffect(() => {
    const audioSource = voiceAudioPath || mediaPath;
    if (!audioSource) {
      setWaveformPeaks([]);
      return;
    }
    let cancelled = false;
    assetsIpc
      .getWaveformPeaks(audioSource, 48)
      .then((res) => {
        if (!cancelled && Array.isArray(res.peaks)) {
          setWaveformPeaks(res.peaks);
        }
      })
      .catch(() => {
        // 测试环境或无 FFmpeg 时静默回退
      });
    return () => {
      cancelled = true;
    };
  }, [voiceAudioPath, mediaPath]);

  const handleToggleProxy = async () => {
    if (!mediaPath) return;
    if (proxyPath) {
      setUseProxy((prev) => !prev);
      return;
    }
    setIsGeneratingProxy(true);
    try {
      const artifact = await assetsIpc.generateProxy(mediaPath);
      setProxyPath(artifact.proxyPath);
      setUseProxy(true);
      toast.success("已生成 720p 代理剪辑文件，拖拽预览更流畅");
    } catch (e: unknown) {
      showActionableError("生成 720p 代理失败", e);
    } finally {
      setIsGeneratingProxy(false);
    }
  };

  const activeVideoPath = useProxy && proxyPath ? proxyPath : mediaPath;
  const videoSrc = activeVideoPath
    ? convertFileSrc(activeVideoPath)
    : undefined;
  const voiceSrc = voiceAudioPath ? convertFileSrc(voiceAudioPath) : undefined;
  const bgmSrc = bgmAudioPath ? convertFileSrc(bgmAudioPath) : undefined;

  useEffect(() => {
    setVideoLoadError(false);
  }, [videoSrc]);

  // 1. 同步外部 isPlaying 状态至 video、voice、bgm
  useEffect(() => {
    const video = videoRef.current;
    const voice = voiceRef.current;
    const bgm = bgmRef.current;

    if (isPlaying) {
      video?.play().catch(() => {});
      voice?.play().catch(() => {});
      bgm?.play().catch(() => {});
    } else {
      video?.pause();
      voice?.pause();
      bgm?.pause();
    }
  }, [isPlaying]);

  // 2. 外部 seek 时间跳转时同步位置
  useEffect(() => {
    const video = videoRef.current;
    const voice = voiceRef.current;
    const bgm = bgmRef.current;

    if (video && Math.abs(video.currentTime - currentTime) > 0.4) {
      video.currentTime = currentTime;
    }
    if (voice && Math.abs(voice.currentTime - currentTime) > 0.4) {
      voice.currentTime = currentTime;
    }
    if (bgm && Number.isFinite(bgm.duration) && bgm.duration > 0) {
      const targetBgmTime = currentTime % bgm.duration;
      if (Math.abs(bgm.currentTime - targetBgmTime) > 0.4) {
        bgm.currentTime = targetBgmTime;
      }
    }
  }, [currentTime]);

  // 3. 动态倍速调节
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
    if (voiceRef.current) {
      voiceRef.current.playbackRate = playbackRate;
    }
    if (bgmRef.current) {
      bgmRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // 4. 动态音频避让 (Audio Ducking)
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = voiceSrc ? 0.2 : 1.0;
    }

    if (bgmRef.current) {
      const isVoiceSpeaking = Boolean(
        voiceSrc && currentTime < (voiceDuration || duration),
      );
      if (isVoiceSpeaking && enableAudioDucking) {
        bgmRef.current.volume = bgmDuckingLevel;
      } else {
        bgmRef.current.volume = bgmVolume;
      }
    }
  }, [
    voiceSrc,
    currentTime,
    voiceDuration,
    duration,
    enableAudioDucking,
    bgmVolume,
    bgmDuckingLevel,
  ]);

  // 5. 当前时间戳命中的字幕卡
  const activeSubtitle = useMemo(() => {
    if (!subtitles || subtitles.length === 0) return null;
    return (
      subtitles.find(
        (s) => currentTime >= s.start && currentTime < s.start + s.duration,
      ) ?? null
    );
  }, [subtitles, currentTime]);

  // 6. 当前时间戳所处的分镜切片（预排序 sceneCuts，避免每帧 currentTime 重复排序）
  const sortedSceneCuts = useMemo(() => {
    if (!sceneCuts || sceneCuts.length === 0) return [];
    return [...sceneCuts].sort((a, b) => a - b);
  }, [sceneCuts]);

  const activeSceneIndex = useMemo(() => {
    if (sortedSceneCuts.length === 0) return null;
    let prev = 0;
    for (let i = 0; i < sortedSceneCuts.length; i++) {
      const cut = sortedSceneCuts[i];
      if (cut !== undefined && currentTime >= prev && currentTime < cut) {
        return i + 1;
      }
      prev = cut ?? prev;
    }
    return sortedSceneCuts.length + 1;
  }, [sortedSceneCuts, currentTime]);

  const getContainerRatioStyle = () => {
    switch (aspectRatio) {
      case "16:9":
        return "w-full max-w-[540px] max-h-[265px] aspect-video";
      case "1:1":
        return "h-[255px] aspect-square";
      case "9:16":
      default:
        return "h-[250px] sm:h-[275px] aspect-[9/16]";
    }
  };

  const resolutionText =
    aspectRatio === "9:16"
      ? "1080×1920"
      : aspectRatio === "16:9"
        ? "1920×1080"
        : "1080×1080";

  return (
    <div className="flex flex-col rounded-2xl border border-border bg-surface overflow-hidden shadow-sm">
      {/* 1. 顶部监看控制栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-elevated/60 px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded-lg bg-bg border border-border p-0.5 text-[10px] font-mono shadow-[var(--studio-inset-highlight)]">
            <button
              type="button"
              onClick={() => setAspectRatio("9:16")}
              className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                aspectRatio === "9:16"
                  ? "bg-surface text-gold border border-gold/40 font-bold shadow-xs"
                  : "border border-transparent text-text-muted hover:text-text-primary"
              }`}
              title="微短剧竖屏 (9:16 抖音/TikTok/快手)"
            >
              9:16 短剧
            </button>
            <button
              type="button"
              onClick={() => setAspectRatio("16:9")}
              className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                aspectRatio === "16:9"
                  ? "bg-surface text-gold border border-gold/40 font-bold shadow-xs"
                  : "border border-transparent text-text-muted hover:text-text-primary"
              }`}
              title="影视长剧横屏 (16:9 B站/YouTube)"
            >
              16:9 影视
            </button>
            <button
              type="button"
              onClick={() => setAspectRatio("1:1")}
              className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                aspectRatio === "1:1"
                  ? "bg-surface text-gold border border-gold/40 font-bold shadow-xs"
                  : "border border-transparent text-text-muted hover:text-text-primary"
              }`}
              title="社交正方形 (1:1)"
            >
              1:1 方形
            </button>
          </div>

          {aspectRatio === "9:16" && (
            <button
              type="button"
              onClick={() => setShowSafeZone((prev) => !prev)}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-medium transition-all cursor-pointer ${
                showSafeZone
                  ? "bg-gold-muted border-gold/50 text-gold font-bold"
                  : "bg-bg border-border text-text-muted hover:text-text-primary"
              }`}
              title="切换抖音/TikTok平台防遮挡安全区辅助线"
            >
              <IconShield size={11} />
              <span>安全区</span>
            </button>
          )}

          {hasUploadedVideo && mediaPath && (
            <button
              type="button"
              disabled={isGeneratingProxy}
              onClick={() => void handleToggleProxy()}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-medium transition-all cursor-pointer disabled:opacity-50 ${
                useProxy
                  ? "bg-emerald-500/15 border-emerald-500/45 text-emerald-400 font-bold"
                  : "bg-bg border-border text-text-muted hover:text-text-primary"
              }`}
              title="生成或切换至 720p 低码率代理文件以加速 4K 拖拽预览"
            >
              <IconZap size={11} />
              <span>
                {isGeneratingProxy
                  ? "代理生成中..."
                  : useProxy
                    ? "720p代理"
                    : "原画/代理"}
              </span>
            </button>
          )}
        </div>

        {/* 右侧：紧凑内联音频频谱仪 */}
        <div className="hidden sm:flex items-center gap-2 pointer-events-none">
          <span className="font-mono text-[9px] tracking-wider text-text-muted uppercase">
            48kHz
          </span>
          <div className="h-5 w-20 rounded-md overflow-hidden border border-border bg-bg/80 p-0.5">
            <AudioVisualizerCanvas isPlaying={isPlaying} />
          </div>
          {waveformPeaks.length > 0 && (
            <div className="flex h-4 w-16 items-end gap-[1px] rounded bg-bg/80 px-1 py-0.5 border border-border/60">
              {waveformPeaks.slice(0, 20).map((p, idx) => (
                <span
                  key={idx}
                  className="flex-1 bg-gold/70 rounded-t-[1px]"
                  style={{
                    height: `${Math.max(15, Math.min(100, Math.round(p * 100)))}%`,
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 2. 中央暗房画幅舞台 */}
      <div className="relative flex items-center justify-center bg-zinc-950/[0.04] dark:bg-black/35 px-4 py-3">
        <div
          className={`relative flex items-center justify-center overflow-hidden rounded-xl bg-zinc-950 ring-1 ring-white/10 shadow-[0_14px_36px_-12px_rgba(0,0,0,0.45)] transition-all duration-300 ${getContainerRatioStyle()}`}
        >
          {hasUploadedVideo && videoSrc ? (
            <>
              <video
                ref={videoRef}
                key={videoSrc}
                src={videoSrc}
                className="h-full w-full object-cover"
                controls={false}
                playsInline
                onTimeUpdate={(e) =>
                  onTimeUpdate?.(e.currentTarget.currentTime)
                }
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) {
                    onDurationChange?.(d);
                  }
                }}
                onError={() => {
                  setVideoLoadError(true);
                }}
                onEnded={() => onEnded?.()}
              />

              {/* 原生预览失败兜底提示 */}
              {videoLoadError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950/90 z-10 p-2 text-center pointer-events-none">
                  <div className="flex flex-col items-center justify-center p-3 rounded-xl bg-black/75 backdrop-blur-md border border-amber-500/30 max-w-[90%] shadow-lg">
                    <span className="text-xl">⚠️</span>
                    <span className="text-[10px] font-bold text-amber-300 mt-1">
                      当前视频格式暂不支持原生预览
                    </span>
                    <span className="text-[8px] text-zinc-400 mt-0.5">
                      时长与元数据已就绪，不影响智能体分析与导出
                    </span>
                  </div>
                </div>
              )}

              {/* 短剧防遮挡安全区网格 (Safe Zone Grid) */}
              {showSafeZone && aspectRatio === "9:16" && (
                <div className="absolute inset-0 pointer-events-none z-15 flex flex-col justify-between p-1.5 animate-fade-in select-none">
                  {/* 顶部防遮挡区域 (关注/搜索栏) */}
                  <div className="h-6 w-full border-b border-dashed border-red-500/40 bg-red-500/5 flex items-center justify-center">
                    <span className="text-[7px] font-mono text-red-400 opacity-60">
                      顶部交互避让区
                    </span>
                  </div>

                  {/* 画面中心黄金交叉标线 */}
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div className="w-4 h-[1px] bg-gold/40" />
                    <div className="h-4 w-[1px] bg-gold/40 absolute" />
                  </div>

                  {/* 右侧互动按钮区 (头像/点赞/评论/转发) */}
                  <div className="absolute right-1 bottom-14 top-10 w-6 border-l border-dashed border-amber-500/40 bg-amber-500/5 flex flex-col items-center justify-around py-1">
                    <span className="text-[6px] font-mono text-amber-400 opacity-60 [writing-mode:vertical-rl]">
                      右侧互动区
                    </span>
                  </div>

                  {/* 底部标题文案区 (用户ID/解说文案/声音胶盘) */}
                  <div className="h-12 w-full border-t border-dashed border-red-500/40 bg-red-500/5 flex items-center justify-center">
                    <span className="text-[7px] font-mono text-red-400 opacity-60">
                      底部标题/声音避让区
                    </span>
                  </div>

                  {/* 推荐安全字幕投放框 */}
                  <div className="absolute bottom-14 left-2 right-8 h-8 border border-emerald-500/60 bg-emerald-500/10 rounded flex items-center justify-center">
                    <span className="text-[7px] font-mono text-emerald-400 font-bold">
                      🎯 黄金字幕区 (Safe)
                    </span>
                  </div>
                </div>
              )}

              {/* 实时 60fps 花字字幕叠层 (Subtitle Overlay，隔离浅色主题文本覆写) */}
              {activeSubtitle && (
                <div
                  data-video-overlay="true"
                  className="absolute bottom-5 inset-x-2 flex items-center justify-center text-center pointer-events-none z-10 animate-fade-in"
                >
                  <span className={getSubtitleClass(subtitleStyle)}>
                    {activeSubtitle.text}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div
              onClick={onImportVideo}
              className="flex flex-col items-center justify-center gap-1.5 text-zinc-300 cursor-pointer p-3 hover:text-amber-300 transition-colors text-center"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-white/8 text-amber-300">
                <IconFilm size={16} />
              </div>
              <span className="text-[10.5px] font-bold text-white">
                选择视频素材
              </span>
              <span className="text-[8.5px] text-zinc-400">
                9:16 短剧竖屏优先
              </span>
            </div>
          )}

          {/* 悬浮时间码与画幅胶囊 */}
          <div className="absolute top-2 left-2 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[8px] font-mono text-amber-300 backdrop-blur-md pointer-events-none z-10">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>
              {activeSceneIndex ? `镜 ${activeSceneIndex} · ` : ""}
              {aspectRatio} ({resolutionText})
            </span>
          </div>

          {/* 画面中央播放快捷覆盖层 */}
          {hasUploadedVideo && (
            <button
              type="button"
              onClick={onTogglePlay}
              className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 hover:opacity-100 transition-opacity cursor-pointer z-10"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-md shadow-lg">
                {isPlaying ? <IconPause size={15} /> : <IconPlay size={15} />}
              </span>
            </button>
          )}
        </div>

        {/* 隐藏的旁白配音音频播放器 */}
        {voiceSrc && (
          <audio
            ref={voiceRef}
            src={voiceSrc}
            controls={false}
            playsInline
            className="hidden"
          />
        )}

        {/* 隐藏的背景音乐音频播放器 */}
        {bgmSrc && (
          <audio
            ref={bgmRef}
            src={bgmSrc}
            controls={false}
            playsInline
            loop
            className="hidden"
          />
        )}
      </div>

      {/* 3. 底部专业播控条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-elevated/50 px-3.5 py-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onTogglePlay}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-surface border border-border text-text-primary hover:border-gold hover:text-gold transition-colors cursor-pointer"
            title={isPlaying ? "暂停 (Space)" : "播放 (Space)"}
          >
            {isPlaying ? <IconPause size={12} /> : <IconPlay size={12} />}
          </button>

          <span
            ref={timecodeRef}
            className="font-mono text-[11px] font-medium text-text-secondary tabular-nums"
          >
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg bg-bg border border-border p-0.5 text-[10px] font-mono text-text-muted">
            {SPEED_OPTIONS.map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => setPlaybackRate(rate)}
                className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                  playbackRate === rate
                    ? "bg-surface text-gold border border-gold/40 font-bold"
                    : "border border-transparent hover:text-text-primary"
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>

          {voiceSrc && (
            <span className="hidden sm:inline-flex items-center gap-1 rounded-md bg-gold-muted border border-gold/30 px-1.5 py-0.5 font-mono text-[9px] text-gold font-bold">
              <IconMic size={10} />
              <span>旁白对齐</span>
            </span>
          )}

          {bgmSrc && (
            <span className="hidden sm:inline-flex items-center gap-1 rounded-md bg-ai-muted border border-ai/30 px-1.5 py-0.5 font-mono text-[9px] text-ai font-bold">
              <IconWave size={10} />
              <span>BGM闪避</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
});
