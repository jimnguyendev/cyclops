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
Object.defineProperty(PlainDate.prototype,Symbol.toStringTag,{value:"Temporal.PlainDate",configurable:true});
host.expose({Temporal:{PlainDate}});
})
