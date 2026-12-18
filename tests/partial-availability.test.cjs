const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const {element,walk}=require("./fake-dom.cjs");
const source=fs.readFileSync(path.join(__dirname,"../app.js"),"utf8");
const render=source.slice(source.indexOf("function renderFacilities()"),source.indexOf("/** GPS更新時"));
function status({live=true,simulation=false,recorded=false,available=3,level="unknown"}={}){
  const facility={id:"a",prefecture:"岡山県",category:"shopping"};
  const facilityList=element();
  const ctx={document:{querySelector:()=>element(),createElement:element},facilityList,facilityQuery:element(),areaToggle:element(),sortDistanceButton:element(),resetFiltersButton:element(),facilityCount:element(),facilityEmpty:element(),
    state:{filters:{},sortByDistance:false},getFilteredFacilities:()=>[facility],isExample:()=>false,isEnglish:()=>false,ui:ja=>ja,updateScopeNotice:()=>{},shortName:()=>"施設",regionMunicipality:()=>"岡山市",getCategoryLabel:()=>"商業施設",getFacilityOccupancy:()=>({live,simulation,available,level,total:10}),isRecordedReplayFacility:()=>recorded,VOICE_TEST_FACILITY_ID:"voice-test",getOccupancyLabel:()=>"",getOperatingStatus:()=>({}),updateFacilityDistance:()=>{}};
  vm.runInNewContext(render+"\nrenderFacilities();",ctx);
  const entries=walk(facilityList);
  return {badge:entries.find(n=>n.classList.contains("availability-badge")),text:facilityList.textContent};
}
test("partial live availability shows only confirmed count",()=>{
  const v=status();
  assert.equal(v.badge.textContent,"一部確認済み");
  assert.match(v.text,/空き確認済み 3区画/);
});
test("offline or entirely unknown never claims partial availability",()=>{
  assert.equal(status({live:false}).badge.textContent,"未確認");
  assert.equal(status({available:0}).badge.textContent,"未確認");
});
test("recordings and samples retain their explicit labels",()=>{
  assert.equal(status({recorded:true}).badge.textContent,"録画反映中");
  assert.equal(status({simulation:true}).badge.textContent,"参考");
});
