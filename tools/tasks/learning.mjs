// All inputs are aggregates. Keep names as escaped text, including in the print view.
const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const count = (n, max) => Number.isInteger(n) && n >= 0 && n <= max
const title = (s, max) => typeof s === 'string' && s.length <= max && s.trim() === s &&
  s.length > 0 && !/\s\s|[\x00-\x1f]/.test(s)

export function learningReport({course,group,weekOf,enrolled,active,assigned,completed,dailyActive,skills}) {
  const first = new Date(weekOf)
  if (!title(course,36) || !title(group,20) || typeof weekOf !== 'string' ||
      first.getUTCDay() !== 1 || weekOf !== first.toISOString().slice(0,10) ||
      !count(enrolled,99999) || !enrolled || !count(active,enrolled) ||
      !count(assigned,999999) || !count(completed,assigned) ||
      !Array.isArray(dailyActive) || dailyActive.length !== 7 ||
      !dailyActive.every(n => count(n,active)) || dailyActive.reduce((a,b)=>a+b) < active ||
      !Array.isArray(skills) || skills.length !== 4 || new Set(skills.map(s => s?.name)).size !== 4 ||
      !skills.every(s => title(s?.name,16) && count(s.score,100)))
    throw Error('Invalid weekly learning data')
  const date = d => d.toISOString().slice(0,10).split('-').reverse().join('/')
  const period = date(first)+' – '+date(new Date(first.getTime()+6*86400000))
  const days = ['T2','T3','T4','T5','T6','T7','CN']
  const peak = Math.max(...dailyActive)
  const lowest = Math.min(...skills.map(s => s.score))
  const rate = (n,d) => d ? Math.round(100*n/d)+'%' : '—'
  const stats = [
    ['Sĩ số',enrolled,'học viên'],
    ['Có hoạt động',active,rate(active,enrolled)+' sĩ số'],
    ['Hoàn thành bài tập',rate(completed,assigned),completed+' / '+assigned+' bài đã giao'],
    ['Chưa hoạt động',enrolled-active,'học viên trong tuần'],
  ]
  const html = `<!doctype html><html lang="vi"><meta charset="utf-8"><title>Báo cáo học tập</title>
<style>
@page{size:1240px 876px;margin:0}
*{box-sizing:border-box}
body{margin:0;color:#162947;font:18px Arial,sans-serif;background:#f3f6fc}
main{width:1240px;height:876px;padding:48px 56px}
header,.row,.stats,.skill,footer,.columns{display:flex;align-items:center;justify-content:space-between}
header{color:#475b79;font-size:19px}
.brand{color:#3949bf;font-size:16px;font-weight:bold;letter-spacing:2px}
i{display:inline-block;width:7px;background:#505ae2;border-radius:3px;margin-right:4px}
h1{font-size:46px;letter-spacing:-1px;margin:0}
.row{margin:20px 0 30px}
.group{font-weight:bold;border:1px solid #cbd3f8;border-radius:22px;padding:10px 21px;color:#3544bc;background:#e9edff}
.stats{background:#172e53;border-radius:20px;color:white;padding:30px 0}
.stat{width:282px;padding-left:34px;border-left:1px solid #405578;font-size:18px;color:#d3e0f4}
.stat:first-child{border:0}
.value{font-size:46px;font-weight:bold;margin:8px 0;color:white}
.stat:nth-child(3) .value{color:#71e6c3}
small{font-size:16px}
.columns{margin-top:24px}
section{background:white;border-radius:18px;border:1px solid #dee5f2;height:338px;padding:28px 32px}
h2{font-size:24px;margin:0 0 9px}
.sub,footer{color:#566884;font-size:16px}
svg{display:block;margin-top:8px}
.skill{margin-top:27px;font-size:18px}
.skill span{width:142px}
.track{width:222px;height:13px;background:#edf0f7;border-radius:7px}
.track div{height:13px;border-radius:7px}
.skill b{width:40px;text-align:right}
footer{padding-top:22px;margin-top:25px;border-top:1px solid #d6deed}
footer b{color:#172e53}
</style><body><main>
<header><div class="brand"><i style="height:10px"></i><i style="height:17px"></i><i style="height:24px"></i> &nbsp; BÁO CÁO HỌC TẬP</div><div>${period}</div></header>
<div class="row"><h1>${escape(course)}</h1><div class="group">${escape(group)}</div></div>
<div class="stats">${stats.map(([label,value,note])=>`<div class="stat"><div>${label}</div><div class="value">${value}</div><small>${note}</small></div>`).join('')}</div>
<div class="columns"><section style="width:610px"><h2>Hoạt động theo ngày</h2>
<div class="sub">Số học viên có ít nhất một hoạt động học tập</div>
<svg xmlns="http://www.w3.org/2000/svg" width="544" height="210" viewBox="0 0 544 210" font-family="Arial" font-size="16" text-anchor="middle">
<path d="M0 174H544" stroke="#d8e0f0"/>
${dailyActive.map((n,i)=>{
  const x=32+i*80, h=Math.round(n*138/(peak||1))
  return `<text x="${x}" y="${165-h}" font-weight="bold" fill="#162947">${n}</text>
<rect x="${x-28}" y="${174-h}" width="56" height="${h}" rx="5" fill="${n===peak?'#4856d8':'#abb9ff'}"/>
<text x="${x}" y="202" fill="#566884">${days[i]}</text>`
}).join('')}
</svg></section>
<section style="width:494px"><h2>Kết quả theo kỹ năng</h2><div class="sub">Điểm trung bình trên thang 100</div>
${skills.map(({name,score})=>`<div class="skill"><span>${escape(name)}</span><div class="track"><div style="width:${score}%;background:${score===lowest?'#df8947':'#16947f'}"></div></div><b>${score}</b></div>`).join('')}</section></div>
<footer><div><b>Điểm thấp nhất</b> &nbsp; ${skills.filter(s=>s.score===lowest).map(s=>escape(s.name)).join(', ')} · ${lowest}/100</div><div>${assigned-completed} bài tập chưa hoàn thành</div></footer>
</main></body></html>`
  return {html,expected:[course,group,period,completed+' / '+assigned+' bài đã giao']}
}
