// ISO calendar operations for reports. V8's optional Rust calendar is absent.
(function(host,window){
"use strict";
const integer=v=>{
  const n=Number(v);
  if (!Number.isSafeInteger(n)) throw new RangeError("Expected a whole number");
  return n;
};
const pad=(n,k=2)=>String(n).padStart(k,"0");
const overflow=o=>{
  const v=o?.overflow??"constrain";
  if (v!=="constrain" && v!=="reject") throw new RangeError("Invalid overflow");
  return +(v==="reject");
};
const slot=host.field();
class PlainDate {
  constructor(year,month,day,calendar="iso8601"){
    if (calendar!=="iso8601") throw new RangeError("Only the ISO calendar is supported");
    slot.set(this,host.isoDate([integer(year),integer(month),integer(day),0,0,1]));
  }
  static from(input,options){
    const reject=overflow(options);
    if (typeof input==="string") {
      const m=/^([+-]\d{6}|\d{4})-(\d\d)-(\d\d)(?:\[u-ca=iso8601\])?$/.exec(input);
      if (!m || m[1]==="-000000") throw new RangeError("Expected an ISO date");
      return new PlainDate(+m[1],+m[2],+m[3]);
    }
    const y=integer(input.year),month=integer(input.month),day=integer(input.day);
    if (reject) return new PlainDate(y,month,day,input.calendar);
    const mm=Math.max(1,Math.min(12,month));
    return new PlainDate(y,mm,Math.max(1,Math.min(day,host.isoDate([y,mm,1,0,0,1])[4])),input.calendar);
  }
  static compare(a,b){return Math.sign(slot.get(PlainDate.from(a))[3]-slot.get(PlainDate.from(b))[3]);}
  get year(){return slot.get(this)[0];}
  get month(){return slot.get(this)[1];}
  get day(){return slot.get(this)[2];}
  get calendarId(){return "iso8601";}
  get monthCode(){return "M"+pad(this.month);}
  get daysInMonth(){return slot.get(this)[4];}
  get daysInYear(){return slot.get(this)[5];}
  get inLeapYear(){return this.daysInYear===366;}
  get dayOfWeek(){return ((slot.get(this)[3]+3)%7+7)%7+1;}
  get dayOfYear(){return slot.get(this)[3]-host.isoDate([this.year,1,1,0,0,1])[3]+1;}
  get daysInWeek(){return 7;}
  get monthsInYear(){return 12;}
  add(value,options){return shift(this,value,1,options);}
  subtract(value,options){return shift(this,value,-1,options);}
  equals(other){return PlainDate.compare(this,other)===0;}
  toString(){
    const y=this.year;
    return (y<0?"-"+pad(-y,6):y>9999?"+"+pad(y,6):pad(y,4))+"-"+pad(this.month)+"-"+pad(this.day);
  }
  toJSON(){return this.toString();}
  valueOf(){throw new TypeError("Use Temporal.PlainDate.compare");}
}
function shift(date,value,sign,options) {
  if (!value || typeof value!=="object") throw new TypeError("Expected calendar units");
  const fields=["years","months","weeks","days"];
  if (!fields.some(k=>k in value) || Object.keys(value).some(k=>!fields.includes(k))) throw new RangeError("Expected calendar units");
  const [y,m,w,d]=fields.map(k=>integer(value[k]??0));
  if(Math.min(y,m,w,d)<0 && Math.max(y,m,w,d)>0) throw new RangeError("Mixed duration signs");
  const out=host.isoDate([date.year,date.month,date.day,sign*(12*y+m),sign*(7*w+d),overflow(options)]);
  return new PlainDate(out[0],out[1],out[2]);
}

// Keep fractional milliseconds separate from the signed day count.
const second=1000000000n, minute=60n*second, million=1000000n;
const floorMs=ns=>Number(ns/million-(ns%million<0n?1n:0n));
const timestamp=host.field(),zones=host.field(),times=host.field();
const keys=["hour","minute","second","millisecond","microsecond","nanosecond"];
function toClock(v){
  if(v instanceof PlainTime) return v;
  if(typeof v!=="string") return new PlainTime(...keys.map(k=>v[k]??0));
  const m=/^(\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?$/.exec(v);
  if(!m) throw new RangeError("Invalid ISO time");
  const digits=(m[4]??"").padEnd(9,"0");
  return new PlainTime(+m[1],+m[2],+(m[3]??0),+digits.slice(0,3),+digits.slice(3,6),+digits.slice(6));
}
function showTime(v) {
  const fraction=keys.slice(3).map(k=>pad(v[k],3)).join("").replace(/0+$/,"");
  return [v.hour,v.minute,v.second].map(k=>pad(k)).join(":")+(fraction?"."+fraction:"");
}
function timeNs(t){
  return BigInt(t.hour*3600+t.minute*60+t.second)*second+BigInt(t.millisecond*1e6+t.microsecond*1000+t.nanosecond);
}
function elapsed(d){
  if(!d || typeof d!=="object" || d.days || d.weeks || d.months || d.years) throw new RangeError("Expected elapsed time");
  let n=0n;
  for (const [i,key] of keys.entries()) n+=BigInt(integer(d[key+"s"]??0))*[60n*minute,minute,second,million,1000n,1n][i];
  return n;
}
class PlainTime {
  constructor(hour=0,minute=0,second=0,millisecond=0,microsecond=0,nanosecond=0){
    const values=[hour,minute,second,millisecond,microsecond,nanosecond].map(integer);
    if(values.some((v,i)=>v<0||v>=[24,60,60,1000,1000,1000][i])) throw new RangeError("Invalid time");
    times.set(this,values);
  }
  static from(v){return toClock(v);}
  static compare(a,b){return Math.sign(Number(timeNs(toClock(a))-timeNs(toClock(b))));}
  toString(){return showTime(this);}
  toJSON(){return this.toString();}
  valueOf(){throw new TypeError("Use Temporal.PlainTime.compare");}
}
for(const [i,k] of keys.entries()) Object.defineProperty(PlainTime.prototype,k,{get(){return times.get(this)[i]},configurable:true});
function offsetText(value){
  const m=Math.abs(value);
  return (value<0?"-":"+")+pad(Math.floor(m/60))+":"+pad(m%60);
}
function fixed(s){
  if (s==="Z" || s==="UTC") return 0;
  const m=/^([+-])(\d\d):?(\d\d)$/.exec(s);
  if(!m || +m[2]>23 || +m[3]>59) throw new RangeError("Invalid UTC offset");
  return (m[1]==="-"?-1:1)*(60*+m[2]+ +m[3]);
}
function zoneRecord(zone){
  if(typeof zone!=="string") throw new TypeError("Expected time zone");
  if(/^[+-]/.test(zone)){
    const offset=fixed(zone);
    return {name:offsetText(offset),offset};
  }
  const [name,id]=host.zoneData(zone);
  return {name,id};
}
function at(zone,ns){return zone.offset??host.zoneData(zone.id,floorMs(ns));}
function epoch(ns){
  if(typeof ns!=="bigint") throw new TypeError("Expected bigint nanoseconds");
  if(ns < -8640000000000000000000n || ns>8640000000000000000000n) throw new RangeError("Invalid instant");
  return ns;
}
function local(ns){
  const ms=floorMs(ns);
  const date=new Date(ms);
  const sub=Number(ns-BigInt(ms)*million);
  return [new PlainDate(date.getUTCFullYear(),date.getUTCMonth()+1,date.getUTCDate()),
    new PlainTime(date.getUTCHours(),date.getUTCMinutes(),date.getUTCSeconds(),date.getUTCMilliseconds(),Math.floor(sub/1000),sub%1000)];
}
function parseInstant(raw){
  const m=/^(.+?)[Tt ](\d\d:\d\d(?::\d\d(?:[.,]\d{1,9})?)?)(Z|[+-]\d\d:?\d\d)$/.exec(raw);
  if(!m) throw new RangeError("Expected ISO date and time with offset");
  const days=slot.get(PlainDate.from(m[1]))[3];
  return BigInt(days*1440-fixed(m[3]))*minute+timeNs(toClock(m[2]));
}
class Instant {
  constructor(ns){timestamp.set(this,epoch(ns));}
  static from(v){return new Instant(v instanceof Instant?v.epochNanoseconds:parseInstant(v));}
  static fromEpochMilliseconds(ms){return new Instant(BigInt(integer(ms))*million);}
  static fromEpochNanoseconds(ns){return new Instant(ns);}
  static compare(a,b){return Math.sign(Number(Instant.from(a).epochNanoseconds-Instant.from(b).epochNanoseconds));}
  get epochMilliseconds(){return floorMs(timestamp.get(this));}
  get epochNanoseconds(){return timestamp.get(this);}
  add(d){return new Instant(this.epochNanoseconds+elapsed(d));}
  subtract(d){return new Instant(this.epochNanoseconds-elapsed(d));}
  equals(v){return Instant.compare(this,v)===0;}
  toString(){const [d,t]=local(this.epochNanoseconds);return d.toString()+"T"+t.toString()+"Z";}
  toJSON(){return this.toString();}
  toZonedDateTimeISO(zone){return new ZonedDateTime(this.epochNanoseconds,zone);}
  valueOf(){throw new TypeError("Use Temporal.Instant.compare");}
}
class ZonedDateTime {
  constructor(ns,zone,calendar="iso8601"){
    if(calendar!=="iso8601") throw new RangeError("Expected ISO calendar");
    timestamp.set(this,epoch(ns));
    const z=zoneRecord(zone),offset=at(z,ns);
    const [date,time]=local(ns+BigInt(offset)*minute);
    zones.set(this,{id:z.name,offset,date,time});
  }
  static from(v){
    if(v instanceof ZonedDateTime) return new ZonedDateTime(v.epochNanoseconds,v.timeZoneId);
    const m=/^(.+)\[([^\]]+)\]$/.exec(v);
    if(!m) throw new RangeError("Expected ISO instant and zone");
    const z=new ZonedDateTime(parseInstant(m[1]),m[2]);
    if(!m[1].endsWith("Z") && !m[1].endsWith(z.offset)) throw new RangeError("Offset does not match zone");
    return z;
  }
  get epochMilliseconds(){return floorMs(timestamp.get(this));}
  get epochNanoseconds(){return timestamp.get(this);}
  get timeZoneId(){return zones.get(this).id;}
  get offset(){return offsetText(zones.get(this).offset);}
  get offsetNanoseconds(){return zones.get(this).offset*60000000000;}
  toInstant(){return new Instant(this.epochNanoseconds);}
  withTimeZone(zone){return new ZonedDateTime(this.epochNanoseconds,zone);}
  toPlainDate(){return zones.get(this).date;}
  toPlainTime(){return zones.get(this).time;}
  toString(){return this.toPlainDate().toString()+"T"+this.toPlainTime().toString()+this.offset+"["+this.timeZoneId+"]";}
  toJSON(){return this.toString();}
  valueOf(){throw new TypeError("Compare instants explicitly");}
}
for(const k of [...keys,"year","month","day","dayOfWeek","dayOfYear","daysInMonth","calendarId"])
  Object.defineProperty(ZonedDateTime.prototype,k,{get(){return zones.get(this)[keys.includes(k)?"time":"date"][k]},configurable:true});
for(const C of [PlainDate,PlainTime,Instant,ZonedDateTime])
  Object.defineProperty(C.prototype,Symbol.toStringTag,{value:"Temporal."+C.name,configurable:true});
const now=()=>Instant.fromEpochMilliseconds(host.wallTime());
const Now={instant:now,timeZoneId:()=>"UTC",zonedDateTimeISO:(z="UTC")=>now().toZonedDateTimeISO(z),
  plainDateISO:(z="UTC")=>now().toZonedDateTimeISO(z).toPlainDate(),plainTimeISO:(z="UTC")=>now().toZonedDateTimeISO(z).toPlainTime()};
host.expose({Temporal:{PlainDate,PlainTime,Instant,ZonedDateTime,Now}});
})
