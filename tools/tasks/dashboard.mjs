// A standalone print host. The application supplies window.charts(data), which
// mounts/updates its components in #line, #ring and #radar and resolves on paint.
export const paper = {width:1200,height:840}
export function reportData(id) {
  const scores = Array.from({length:12},(_,i)=>40+(i*17+id*13)%55)
  const total=90+id%50
  return {version:'RUN-'+String(id).padStart(4,'0'),scores,
    segments:[{label:'Done',value:total-30,color:'#099267'},{label:'Pending',value:30,color:'#e58124'}],
    skills:{overall:scores[0],listening:scores[1],reading:scores[2],speaking:scores[3],writing:scores[4]},
    rows:Array.from({length:40},(_,i)=>'Q'+String(i+1).padStart(2,'0')+'-'+(10+(id*17+i*7)%90))}
}

export function dashboardHTML(prefetch = true) {
  return `<!doctype html><html lang="vi"><meta charset="utf-8">
<title>Learning dashboard</title><link rel="stylesheet" href="/charts.css">
<style>
@page{size:1200px 840px;margin:0}
*{box-sizing:border-box}body,p,h1,h2{margin:0}body{font:18px Arial;color:#152647}
article{width:1200px;height:840px;padding:36px 60px;break-after:page}
article:last-child{break-after:auto}
header,.row{display:flex;justify-content:space-between;align-items:center}
header{height:64px;border-bottom:2px solid #273765}h1{font-size:30px}h2{font-size:21px}
.row{height:364px}#ring,#radar{width:350px}#radar{padding-top:32px}
.stats{width:305px}.stats p{margin-top:14px}.big{font-size:56px;color:#2746c7}
#line{margin-top:10px;width:1080px;overflow:hidden;height:301px}
.flex{display:flex}.relative{position:relative}.absolute{position:absolute}.top-0{top:0}.right-2{right:8px}.left-0{left:0}
.flex-1{flex:1}.items-center{align-items:center}.flex-col{flex-direction:column}.overflow-x-auto{overflow:auto}
.w-l-plus{width:50px}.w-full{width:100%}.h-full{height:100%}.text-center{text-align:center}
#line .sticky{width:50px;height:300px;flex-shrink:0}#radar .relative{width:250px;height:250px}
#radar .absolute{font-size:14px}#radar .absolute:nth-child(2){left:50%;top:-30px;transform:translateX(-50%)}
#radar .absolute:nth-child(3){top:30%;right:-15%}#radar .absolute:nth-child(4){bottom:-2%;right:10%}
#radar .absolute:nth-child(5){bottom:-2%;left:10%}#radar .absolute:nth-child(6){top:30%;left:-15%}
table{border-collapse:collapse;width:100%;margin-top:14px}td,th{text-align:left;height:32px;padding:4px 12px}
tr:nth-child(even){background:#edf2fc}th{color:white;background:#29429b}td b{display:block;height:8px;background:#4863df}
@media screen{article.detail{display:none}}
</style><body>
<article><header><h1>Báo cáo học tập</h1><b id="revision">Loading</b></header>
<div class="row"><div class="stats"><h2>Tiến độ luyện tập</h2><p class="big" id="percent"></p><p id="count"></p></div>
<div id="ring"></div><div id="radar"></div></div>
<h2>Kết quả theo lần luyện tập</h2><div id="line"></div></article>
<script>
window.onerror=m=>window.problem=String(m)
window.onunhandledrejection=e=>window.problem=String(e.reason)
const get = async id => (await fetch('/data/'+id)).json()
// Fetch the initial series and the requested revision while the JS loads.
const initialData=${prefetch ? 'get(0)' : 'null'}
const requested=location.search.slice(1)
const firstData=${prefetch ? 'requested && get(requested)' : 'null'}
</script>
<script src="/charts.js"></script>
<script>
const sample=score=>document.querySelector('#line canvas').getContext('2d').getImageData(80,Math.round(540-4.8*score),1,1).data.join(',')
const details=Array.from({length:2},()=>{
 const sheet=document.createElement('article')
 sheet.className='detail'
 sheet.innerHTML='<header><h1>Chi tiết kết quả</h1><b></b></header>'+
   '<table><thead><tr><th>Bài luyện tập<th>Điểm<th style="width:60%">Tỷ lệ</tr></thead><tbody>'+
   '<tr><td></td><td></td><td><b></b></td></tr>'.repeat(20)+'</tbody></table>'
 document.body.appendChild(sheet)
 return {title:sheet.querySelector('header b'), cells:sheet.querySelectorAll('td')}
})
let previous
async function update(data){
 window.ready=null
 const d=await data
 const before=sample(previous)
 await window.charts(d)
 const after=sample(d.scores[0])
 if (before!=='55,67,219,255' || after!==before ||
     (Math.abs(previous-d.scores[0])>4 && sample(previous)===before)) throw Error('line chart did not update')
 previous=d.scores[0]
 const total=d.segments[0].value+30
 document.querySelector('#percent').textContent=Math.round(100*d.segments[0].value/total)+'%'
 document.querySelector('#count').textContent=d.segments[0].value+' / '+total+' bài đã hoàn thành'
 document.querySelector('#revision').textContent=d.version
 for(let page=0;page<2;page++){
   const {title, cells}=details[page]
   title.textContent=d.version+' · '+(page+2)+'/3'
   for(let row=0;row<20;row++){
     const item=d.rows[page*20+row]
     cells[row*3].textContent=item
     cells[row*3+1].textContent=item.slice(-2)
     cells[row*3+2].firstElementChild.style.width=item.slice(-2)+'%'
   }
 }
 await document.fonts.ready
 if(document.querySelectorAll('article').length!==3 ||
    !Array.from(document.querySelectorAll('article header b')).every(b=>b.textContent.startsWith(d.version)))
   throw Error('mixed report revisions')
 return window.ready=d.version
}
async function render(){
 const initial=await ${prefetch ? 'initialData' : 'get(0)'}
 await window.charts(initial)
 previous=initial.scores[0]
 window.renderReport=id=>update(get(id))
 if (requested) await update(${prefetch ? 'firstData' : 'get(requested)'})
 else window.ready=initial.version
}
render().catch(e=>window.problem=String(e))
</script></body></html>`
}
