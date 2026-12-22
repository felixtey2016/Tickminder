"use client";

import { ImageOff } from "lucide-react";
import { useState } from "react";

// A cached response can finish before hydration. The parent keys this by versioned URL.
export function GameCover({src, fallback}:{src:string; fallback:string}) {
  const [failed,setFailed]=useState(false);
  return failed
    ? <div className="tickgame-cover-fallback" aria-hidden="true"><ImageOff size={20}/>{fallback}</div>
    : <img src={src} alt="" width={640} height={360} loading="lazy" decoding="async"
        ref={image=>{if(image?.complete && !image.naturalWidth)setFailed(true);}}
        onError={()=>setFailed(true)}/>;
}
