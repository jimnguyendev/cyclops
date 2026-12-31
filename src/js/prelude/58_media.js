// Deterministic offline media for headless pages. No device access.
(function(host,window){
"use strict";
const {fault,field,platform,expose}=host;
const buffers=field(),jobs=field(),streams=field(),videos=field();
class AudioBuffer {
  constructor({numberOfChannels:n=1,length,sampleRate}){
    if(!Number.isInteger(n)||n<1||n>32||!Number.isInteger(length)||length<1||n*length>16777216||
       !(sampleRate>=8000&&sampleRate<=192000)) throw fault("NotSupportedError","Unsupported audio format");
    buffers.set(this,{channels:Array.from({length:n},()=>new Float32Array(length)),sampleRate:+sampleRate,length});
  }
  get sampleRate(){return buffers.get(this).sampleRate;}
  get length(){return buffers.get(this).length;}
  get numberOfChannels(){return buffers.get(this).channels.length;}
  get duration(){return this.length/this.sampleRate;}
  getChannelData(index){
    const data=buffers.get(this).channels[index>>>0];
    if(!data) throw fault("IndexSizeError","No such audio channel");
    return data;
  }
  copyToChannel(src,ch,start=0){this.getChannelData(ch).set(src.subarray(0,Math.max(0,this.length-start)),Math.min(this.length,start));}
  copyFromChannel(dst,ch,start=0){dst.set(this.getChannelData(ch).subarray(start,start+dst.length));}
}
class AudioBufferSourceNode extends window.EventTarget {
  constructor(context){super(); this.context=context; this.buffer=null; this.connected=false;}
  connect(to){
    if(to!==this.context.destination) throw fault("NotSupportedError","Only direct output is supported");
    this.connected=true;
  }
  disconnect(){this.connected=false;}
  start(when=0,offset=0,duration=Infinity){
    const job=jobs.get(this.context);
    if(this.started || job.rendered) throw fault("InvalidStateError","Source already started");
    if(![+when,+offset].every(v=>Number.isFinite(v)&&v>=0)||!(duration>=0)) throw new RangeError("Invalid audio time");
    this.started=true;
    job.sources.push({node:this,when:+when,offset:+offset,duration:+duration});
  }
}
class OfflineAudioContext extends window.EventTarget {
  constructor(n,length,sampleRate){
    super();
    const output=new AudioBuffer(typeof n==="object"?n:{numberOfChannels:n,length,sampleRate});
    jobs.set(this,{output,sources:[],rendered:false});
    this.destination={context:this};
    this.state="suspended";
  }
  get sampleRate(){return jobs.get(this).output.sampleRate;}
  get length(){return jobs.get(this).output.length;}
  createBuffer(n,length,sampleRate){return new AudioBuffer({numberOfChannels:n,length,sampleRate});}
  createBufferSource(){return new AudioBufferSourceNode(this);}
  async decodeAudioData(data,success,error){
    try {
      if(!(data instanceof ArrayBuffer)) throw new TypeError("Expected encoded audio");
      const decoded=host.decodePcm(data);
      if(!decoded) throw fault("EncodingError","Unsupported or invalid audio file");
      const [rate,...channels]=decoded;
      const length=Math.round(channels[0].byteLength/4*this.sampleRate/rate);
      const result=this.createBuffer(channels.length,length,this.sampleRate);
      for(const [i,channel] of channels.entries()){
        const samples=result.getChannelData(i);
        const signal=rate===this.sampleRate?channel:host.mixPcm(samples.buffer,channel,[0,length,0,rate/this.sampleRate,1]);
        samples.set(new Float32Array(signal));
      }
      if(success) Promise.resolve().then(()=>success(result));
      return result;
    } catch(e) {
      if(error) Promise.resolve().then(()=>error(e));
      throw e;
    }
  }
  async startRendering(){
    const job=jobs.get(this);
    if(job.rendered) throw fault("InvalidStateError","Already rendered");
    job.rendered=true; this.state="running";
    const {output}=job,rate=output.sampleRate;
    let work=0;
    for(const {node,when,offset,duration} of job.sources){
      if(!node.connected || !node.buffer) continue;
      const input=buffers.get(node.buffer);
      if(!input) throw new TypeError("Expected AudioBuffer");
      if(when>=output.duration || offset>=input.length/input.sampleRate) continue;
      const from=input.channels.length,to=output.numberOfChannels;
      if(from!==to && Math.max(from,to)>2) throw fault("NotSupportedError","Channel layout not supported");
      for(let i=0;i<Math.max(from,to);i++){
        work+=output.length+input.length;
        if(work>67108864) throw fault("NotSupportedError","Offline audio work limit");
        const ch=output.getChannelData(i%to);
        const opts=[Math.round(when*rate),Math.min(output.length,Math.round(duration*rate)),offset*input.sampleRate,input.sampleRate/rate,from>to?.5:1];
        ch.set(new Float32Array(host.mixPcm(ch.buffer,input.channels[i%from].buffer,opts)));
      }
    }
    this.state="closed";
    return output;
  }
}
class MediaStreamTrack extends window.EventTarget {
  constructor(){super();this.kind="video";this.readyState="live";}
  stop(){this.readyState="ended";}
}
class MediaStream extends window.EventTarget {
  getTracks(){return [streams.get(this).track];}
  getVideoTracks(){return this.getTracks();}
  getAudioTracks(){return [];}
  get active(){return streams.get(this).track.readyState==="live";}
}
for(const C of [OfflineAudioContext,AudioBuffer,AudioBufferSourceNode,MediaStream,MediaStreamTrack]) platform(C);
expose({OfflineAudioContext,AudioBuffer,AudioBufferSourceNode,MediaStream,MediaStreamTrack});
host.canvasStream=(canvas,rate=30)=>{
  if(!Number.isFinite(+rate)||rate<0) throw fault("NotSupportedError","Invalid capture rate");
  const stream=new MediaStream();
  streams.set(stream,{canvas,rate:+rate,track:new MediaStreamTrack()});
  return stream;
};
const video=e=>{
  let state=videos.get(e);
  if(!state) videos.set(e,state={source:null,playing:false,callbacks:new Map(),count:0,id:0});
  return state;
};
host.videoSource=e=>{
  const v=videos.get(e);
  return v?.source?.active ? streams.get(v.source).canvas : null;
};
const schedule=e=>{
  const v=video(e);
  if(!v.playing || v.pending || !v.callbacks.size || !host.videoSource(e)) return;
  v.pending=true;
  host.setTimer(()=>{
    v.pending=false;
    const src=host.videoSource(e);
    if(!src||!v.playing) return;
    const callbacks=[...v.callbacks.values()];
    v.callbacks.clear();
    const now=host.now(),meta={width:src.width,height:src.height,presentedFrames:++v.count,mediaTime:(now-v.started)/1000,presentationTime:now,expectedDisplayTime:now};
    for(const cb of callbacks) cb(now,meta);
  },v.count ? Math.max(1,1000/(streams.get(v.source).rate||30)) : 0,false);
};
host.mix(window.HTMLVideoElement,{
  get srcObject(){return video(this).source;},
  set srcObject(v){
    if(v!==null && !streams.has(v)) throw new TypeError("Expected canvas stream");
    const state=video(this);state.source=v;state.playing=false;state.count=0;
  },
  get videoWidth(){return host.videoSource(this)?.width??0;},
  get videoHeight(){return host.videoSource(this)?.height??0;},
  get readyState(){return host.videoSource(this)?4:0;},
  get paused(){return !video(this).playing;},
  play(){
    if(!host.videoSource(this)) return Promise.reject(fault("NotSupportedError","No canvas stream"));
    const state=video(this);state.playing=true;state.started=host.now();schedule(this);return Promise.resolve();
  },
  pause(){video(this).playing=false;},
  requestVideoFrameCallback(cb){
    if(typeof cb!=="function") throw new TypeError("Expected callback");
    const v=video(this),id=++v.id;v.callbacks.set(id,cb);schedule(this);return id;
  },
  cancelVideoFrameCallback(id){video(this).callbacks.delete(id);}
});
})
