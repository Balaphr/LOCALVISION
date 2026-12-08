import React, {useEffect, useRef, useState} from 'react';
import {Play, Sparkles} from 'lucide-react';
import type {MediaItem} from '../types';
import {mediaStreamUrl, mediaThumbUrl} from '../lib/api';

export function StoryStrip({items, onOpen}:{items:MediaItem[];onOpen:(item:MediaItem)=>void}) {
 if (!items.length) return null;
 return <section className="story-section" aria-label="Video stories">
   <div className="story-heading"><div><p className="story-eyebrow"><Sparkles size={13}/> YOUR MOMENTS IN MOTION</p><h2>Stories <span>✦</span></h2></div><p className="story-subtitle">Tap a story to watch</p></div>
   <div className="story-strip" aria-label="Stories from your video collection">
     {items.map((item,i)=><button key={item.id} className="story-tile" onClick={()=>onOpen(item)} aria-label={`Watch story ${item.title}`}>
       <span className="story-ring"><span className="story-avatar">{item.thumbAvailable?<img loading="lazy" src={mediaThumbUrl(item.id)} alt=""/>:<span className="story-avatar-placeholder"><Play size={24} fill="currentColor"/></span>}<span className="story-play"><Play size={11} fill="currentColor"/></span></span></span>
       <span className="story-name">{item.title}</span><span className="story-number">{String(i+1).padStart(2,'0')} · VIDEO</span>
     </button>)}
   </div>
 </section>
}

export function StoryPlayer({items,initialId,onClose,feed=false}:{items:MediaItem[];initialId:string;onClose:()=>void;feed?:boolean}){
 const [index,setIndex]=useState(Math.max(0,items.findIndex(i=>i.id===initialId)));
 const [direction,setDirection]=useState<'up'|'down'>('up');
 const [muted,setMuted]=useState(false);const [playing,setPlaying]=useState(true);const [error,setError]=useState('');
 const lastWheel=useRef(0);const root=useRef<HTMLDivElement>(null);const video=useRef<HTMLVideoElement>(null);const touch=useRef<{x:number;y:number}|null>(null);
 const item=items[index];
 const close=()=>{if(document.fullscreenElement===root.current)document.exitFullscreen().catch(()=>{});onClose()};
 const next=()=>{setDirection('up');if(index<items.length-1)setIndex(i=>i+1);else if(feed){if(items.length>1)setIndex(0);else if(video.current){video.current.currentTime=0;video.current.play().catch(()=>{})}}else close()};
 const previous=()=>{setDirection('down');if(index>0)setIndex(i=>i-1);else if(video.current)video.current.currentTime=0};
 useEffect(()=>{const el=root.current;if(!feed&&el?.requestFullscreen)el.requestFullscreen().catch(()=>{});return()=>{if(document.fullscreenElement===el)document.exitFullscreen().catch(()=>{})}},[]);
 useEffect(()=>{setError('');const v=video.current;if(!v)return;v.muted=muted;v.play().then(()=>setPlaying(true)).catch(()=>{v.muted=true;setMuted(true);v.play().then(()=>setPlaying(true)).catch(()=>{setPlaying(false);setError('Tap play to start this story.')})})},[item?.id]);
 useEffect(()=>{const handler=(e:KeyboardEvent)=>{if(e.key==='Escape'||e.key==='Backspace'){e.preventDefault();close()}else if(e.key==='ArrowRight'||e.key==='ArrowDown'){e.preventDefault();next()}else if(e.key==='ArrowLeft'||e.key==='ArrowUp'){e.preventDefault();previous()}else if(e.key===' '){e.preventDefault();togglePlay()}};window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler)},[index,items]);
 const togglePlay=()=>{const v=video.current;if(!v)return;if(v.paused)v.play().catch(()=>setError('Tap play to start this story.'));else v.pause()};
 if(!item)return null;
 return <div ref={root} className={`story-player ${feed?'story-feed-mode':''}`} onWheel={e=>{if(!feed||Math.abs(e.deltaY)<18||Date.now()-lastWheel.current<700)return;lastWheel.current=Date.now();if(e.deltaY>0)next();else previous()}} role="dialog" aria-modal="true" aria-label={`Story: ${item.title}`} data-testid="story-player">
  <div className="story-view" onTouchStart={e=>{const t=e.touches[0];touch.current={x:t.clientX,y:t.clientY}}} onTouchEnd={e=>{if(!touch.current)return;const t=e.changedTouches[0];const dx=t.clientX-touch.current.x,dy=t.clientY-touch.current.y;touch.current=null;if(Math.abs(dy)<55||Math.abs(dy)<=Math.abs(dx))return;e.preventDefault();if(dy<0)next();else previous()}}>
    <video key={item.id} ref={video} src={mediaStreamUrl(item.id)} poster={item.thumbAvailable?mediaThumbUrl(item.id):undefined} autoPlay playsInline loop muted={muted} preload="metadata" className={`story-video story-slide-${direction}`} role="button" tabIndex={0} aria-label={playing?'Pause story':'Play story'} onClick={togglePlay} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();togglePlay()}}} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onError={()=>setError('This video could not be played on this device.')} />
    <span className="sr-only" role="status">{error}</span>
  </div>
 </div>
}
