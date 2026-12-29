// node tools/promo.mjs > docs/film/project.json
// bloodshot project validate docs/film/project.json
// export FILM="$PWD/docs/film" then run from a configured Bloodshot checkout
// bloodshot project render "$FILM/project.json" --no-audio -o "$FILM/cyclops.mp4"
// The parcel image comes directly from demo-steps.mjs. Timing is editorial.
const media = {}, clips = []
const film = { version: 1, rate: '24', size: [960,540], media, clips }
const ink = '#0A0A0A', red = '#FF4056', paper = '#F5F1E7', gray = '#B1ACA7'
const move = (value, end=0, at=10) => [{ at: 0, value, ease: 'smooth' }, { at, value:end }]
const rise = { ty:move(26), opacity:move(0,1,7) }
function shot(id, src, rect, at, end, transform, track=clips.length) {
  rect = rect.map(n => n + n%2)
  media[id] = src
  clips.push({ id, src:id, track, at, in:0, duration:end-at, rect, transform })
}
function box(id, color, rect, at, end, radius=0, transform) {
  shot(id,{type:'solid',color,radius},rect,at,end,transform)
}
function label(id, text, size, color, rect, at, end, transform=rise, weight='bold', align='left') {
  shot(id,{type:'text',text,size,color,weight,align},rect,at,end,transform)
}
const total = 336
box('black',ink,[0,0,960,540],0,total)
shot('eye',{type:'path',viewbox:[72,44],commands:[['M',0,22],['C',16,-5,56,-5,72,22],['C',56,49,16,49,0,22],['Z']],fill:red},[48,32,60,36],0,total)
box('pupil',ink,[68,40,20,20],0,total,10,{tx:[{at:0,value:-6},{at:18,value:6},{at:38,value:0}]})
label('brand','Cyclops',28,paper,[122,23,240,52],0,total,{})
label('edition','0.13.0     /     MCP',18,gray,[600,28,310,42],0,total,{},'medium','right')
box('rule','#33302E',[48,91,864,2],0,total)
box('clock',red,[48,91,864,2],0,total,0,{anchor_x:48,scale_x:move(0.001,1,total)})
label('hook','9',190,paper,[45,99,163,220],0,90,{})
label('arrow','→',108,red,[199,116,170,190],5,90,{tx:move(-60),opacity:move(0,1)})
label('end','4',190,red,[350,99,160,220],11,90)
label('unit','model calls',49,paper,[500,177,425,100],12,90)
for (let i=0;i<9;i++) box('call'+i,i<4?red:'#494644',[51+i*96,339,80,31],0,90,5,
  i<4?{scale_y:move(0.1,1,12)}:{opacity:[{at:20,value:1},{at:27+(8-i)*4,value:0.16}]})
label('bench','Three local tasks. All three passed.',37,paper,[48,392,870,64],8,90)
label('comparison','DeepSeek Flash     /     single actions vs. short plans',23,gray,[49,453,885,43],13,90,rise,'regular')
label('example','A repeat order lookup',49,paper,[48,112,874,75],90,187)
box('console','#191919',[48,210,864,255],94,187,16,rise)
label('fn','pickup',34,red,[82,230,155,61],98,187)
label('first','AB-421    →    Parcel K74',34,paper,[254,230,633,61],102,136)
label('next','AB-420',34,paper,[254,230,633,61],136,187)
label('actions','Fill order number',30,paper,[82,314,330,58],107,187)
label('search','→   Search',30,paper,[389,314,200,58],116,187)
label('track','→   Track parcel',30,paper,[576,314,324,58],125,187)
label('reuse','Same plan. New order number.',23,gray,[82,388,748,56],138,187,rise,'regular')
label('verify','Verified',50,paper,[46,151,295,83],187,267)
label('parcel','K73',87,red,[46,217,279,125],191,267)
label('assets','PNG + PDF',27,paper,[49,383,272,54],199,267)
shot('proof','parcel.png',[325,143,585,329],187,267,{tx:move(104),opacity:move(0,1)})
label('callToAction','Try Cyclops.',102,paper,[46,143,871,149],267,total)
label('caption','Two orders. One plan. No API key.',34,gray,[50,312,860,62],272,total)
label('repo','github.com/jimnguyendev/cyclops',31,red,[50,406,874,65],278,total)
console.log(JSON.stringify(film,null,2))
