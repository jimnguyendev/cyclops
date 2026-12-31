// Native VP8 reference frames are isolated by page and decoder.
(function(host,window){
"use strict";
const {field,fault,expose,platform}=host;
const chunks=field(),frames=field(),decoders=field();
function bytes(data) {
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer,data.byteOffset,data.byteLength);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  throw new TypeError("Expected a byte buffer");
}
class EncodedVideoChunk {
  constructor({type,timestamp,duration=null,data}){
    if (!["key","delta"].includes(type) || !Number.isSafeInteger(timestamp) ||
        duration!==null && !(Number.isSafeInteger(duration)&&duration>=0)) throw new TypeError("Invalid chunk");
    const raw=bytes(data);
    if (raw.length>16777216) throw new RangeError("VP8 chunk too large");
    chunks.set(this,{type,timestamp,duration,data:raw.slice()});
  }
  get type(){return chunks.get(this).type;}
  get byteLength(){return chunks.get(this).data.length;}
  get timestamp(){return chunks.get(this).timestamp;}
  get duration(){return chunks.get(this).duration;}
  copyTo(out){bytes(out).set(chunks.get(this).data);}
}
function live(frame) {
  const record=frames.get(frame);
  if (!record?.surface) throw fault("InvalidStateError","Frame is closed");
  return record;
}
host.frameSource=v=>frames.has(v)?live(v):null;
function frameFrom(record){
  const frame=host.create(VideoFrame.prototype);
  frames.set(frame,record);
  return frame;
}
class VideoFrame {
  constructor(){throw fault("NotSupportedError","Use VideoDecoder for VP8 frames");}
  get displayWidth(){return frames.get(this).w;}
  get displayHeight(){return frames.get(this).h;}
  get codedWidth(){return this.displayWidth;}
  get codedHeight(){return this.displayHeight;}
  get timestamp(){return frames.get(this).timestamp;}
  get duration(){return frames.get(this).duration;}
  get format(){return frames.get(this).surface?"RGBA":null;}
  allocationSize(options={}){
    if(options.rect||options.layout||options.format && options.format!=="RGBA") throw fault("NotSupportedError","Only packed RGBA is supported");
    const {w,h}=live(this);
    return w*h*4;
  }
  async copyTo(out,options){
    const target=bytes(out);
    if(target.byteLength<this.allocationSize(options)) throw new TypeError("Output too small");
    const {surface,w,h}=live(this);
    target.set(new Uint8Array(host.readPixels(surface,0,0,w,h)));
    return [{offset:0,stride:w*4}];
  }
  clone(){return frameFrom(live(this));}
  close(){
    const {timestamp,duration}=frames.get(this);
    frames.set(this,{timestamp,duration,w:0,h:0});
  }
}
function configured(decoder){
  const d=decoders.get(decoder);
  if (d.state!=="configured") throw fault("InvalidStateError","Decoder is not configured");
  return d;
}
function reset(d,state){
  if (d.state==="closed") throw fault("InvalidStateError","Decoder is closed");
  if(d.slot) host.vp8(new ArrayBuffer(0),d.slot);
  d.slot=0;
  d.needsKey=true;
  d.state=state;
  d.generation++;
  d.count=d.bytes=0;
}
class VideoDecoder extends window.EventTarget {
  constructor({output,error}){
    super();
    if(typeof output!=="function"||typeof error!=="function") throw new TypeError("Expected callbacks");
    decoders.set(this,{state:"unconfigured",generation:0,count:0,bytes:0,output,error});
  }
  static async isConfigSupported(config){return {supported:config.codec==="vp8",config:{...config}};}
  get state(){return decoders.get(this).state;}
  get decodeQueueSize(){return decoders.get(this).count;}
  configure(config){
    if(config.codec!=="vp8") throw fault("NotSupportedError","Only VP8 is supported");
    reset(decoders.get(this),"configured");
  }
  reset(){reset(decoders.get(this),"unconfigured");}
  close(){reset(decoders.get(this),"closed");}
  decode(chunk){
    const d=configured(this), c=chunks.get(chunk);
    if(!c) throw new TypeError("Expected EncodedVideoChunk");
    if((d.needsKey && c.type!=="key") || !c.data.length || (c.type==="key")!==!(c.data[0]&1)) throw fault("DataError","A VP8 keyframe is required");
    if(d.count>=32 || d.bytes+c.data.length>33554432) throw fault("QuotaExceededError","Too many queued frames");
    const generation=d.generation;
    d.needsKey=false;
    d.count++; d.bytes+=c.data.length;
    Promise.resolve().then(()=>{
      if(generation!==d.generation) return;
      d.count--; d.bytes-=c.data.length;
      let pic;
      try { pic=host.vp8(c.data.buffer,d.slot); } catch {}
      if(!pic){
        reset(d,"closed");
        d.error(fault("EncodingError","Invalid VP8 frame"));
        return;
      }
      const [slot,surface,w,h]=pic;
      d.slot=slot;
      if(!surface) return;
      d.output(frameFrom({surface,w,h,tainted:false,timestamp:c.timestamp,duration:c.duration}));
    });
  }
  async flush(){
    const d=configured(this), generation=d.generation;
    d.needsKey=true;
    await Promise.resolve();
    if(generation!==d.generation) throw fault("AbortError","Decode interrupted");
  }
}
for (const C of [VideoFrame,VideoDecoder,EncodedVideoChunk]) platform(C);
expose({VideoFrame,VideoDecoder,EncodedVideoChunk});
})
