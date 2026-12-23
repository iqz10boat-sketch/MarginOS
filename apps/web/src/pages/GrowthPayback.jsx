import { useEffect, useState } from "react";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";

const today=()=>new Date().toISOString().slice(0,10);
const month=()=>today().slice(0,7)+"-01";
const id=(p)=>p+"-"+crypto.randomUUID();
const currencies=["INR","USD","EUR","GBP"];
const empty={items:[],total:0};
const shown=(v)=>v===null||v===undefined||v===""?"—":v;
const money=(v,c)=>v===null||v===undefined?"—":c+" "+v;
const difference=(left,right)=>{
 const cents=value=>{
  const [whole,fraction=""]=String(value).split(".");
  return BigInt(whole)*100n+BigInt((fraction+"00").slice(0,2));
 };
 let amount=cents(left)-cents(right);
 const negative=amount<0n;if(negative)amount=-amount;
 return (negative?"-":"")+(amount/100n).toString()+"."+(amount%100n).toString().padStart(2,"0");
};
const dateTime=(v)=>v?new Date(v).toLocaleString():"—";
const channelBlank=()=>({channelCode:"",name:""});
const campaignBlank=()=>({channelId:"",campaignCode:id("campaign"),name:""});
const spendBlank=()=>({campaignId:"",sourceSystem:"manual-marketing",sourceRecordId:id("spend"),occurredOn:today(),amount:"0.00",currency:"INR",city:""});
const acquisitionBlank=()=>({pseudonymousCustomerKey:"",sourceSystem:"crm-export",sourceRecordId:id("acquisition"),acquiredAt:today(),city:"",productCategory:"",attributionMethod:"last_touch",attributions:[{campaignId:"",weight:"1.00000000"}]});
const economicsBlank=()=>({acquisitionId:"",sourceSystem:"subscription-export",sourceRecordId:id("economics"),monthStart:month(),subscriptionRevenue:"0.00",variableCosts:"0.00",currency:"INR",status:"active"});
const metricBlank=()=>({campaignId:"",acquisitionPeriodStart:month(),acquisitionPeriodEnd:today(),contributionMonth:month(),currency:"INR",city:""});

function Metric({title,value,note}){return <div className="growth-metric-card"><small>{title}</small><strong>{value}</strong>{note&&<span>{note}</span>}</div>}

export default function GrowthPayback(){
 const {session}=useAuth();
 const canWrite=["tenant_owner","platform_admin","finance_admin"].includes(session?.tenant?.role);
 const [tab,setTab]=useState("metrics"),[form,setForm]=useState("");
 const [channels,setChannels]=useState(empty),[campaigns,setCampaigns]=useState(empty),[spends,setSpends]=useState(empty);
 const [acquisitions,setAcquisitions]=useState(empty),[economics,setEconomics]=useState(empty),[runs,setRuns]=useState(empty);
 const [channel,setChannel]=useState(channelBlank),[campaign,setCampaign]=useState(campaignBlank),[spend,setSpend]=useState(spendBlank);
 const [acquisition,setAcquisition]=useState(acquisitionBlank),[economic,setEconomic]=useState(economicsBlank),[filter,setFilter]=useState(metricBlank);
 const [metric,setMetric]=useState(null),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");

 async function load(){
  setLoading(true);setError("");
  try{
   const [ch,ca,sp,ac,ec,ru]=await Promise.all([
    api("/growth/channels?page=1&limit=100"),api("/growth/campaigns?page=1&limit=100"),
    api("/growth/spend?page=1&limit=100"),api("/growth/acquisitions?page=1&limit=100"),
    api("/growth/economics?page=1&limit=100"),api("/growth/metrics/runs?page=1&limit=50")
   ]);
   setChannels(ch);setCampaigns(ca);setSpends(sp);setAcquisitions(ac);setEconomics(ec);setRuns(ru);
   setCampaign(v=>({...v,channelId:v.channelId||ch.items[0]?.id||""}));
   setSpend(v=>({...v,campaignId:v.campaignId||ca.items[0]?.id||""}));
   setFilter(v=>({...v,campaignId:v.campaignId||ca.items[0]?.id||""}));
   setEconomic(v=>({...v,acquisitionId:v.acquisitionId||ac.items[0]?.id||""}));
  }catch(e){setError(e.message)}finally{setLoading(false)}
 }
 useEffect(()=>{load()},[]);

 function open(kind){
  setForm(kind);setError("");setNotice("");
  if(kind==="channel")setChannel(channelBlank());
  if(kind==="campaign")setCampaign({...campaignBlank(),channelId:channels.items[0]?.id||""});
  if(kind==="spend")setSpend({...spendBlank(),campaignId:campaigns.items[0]?.id||""});
  if(kind==="acquisition")setAcquisition({...acquisitionBlank(),attributions:[{campaignId:campaigns.items[0]?.id||"",weight:"1.00000000"}]});
  if(kind==="economics")setEconomic({...economicsBlank(),acquisitionId:acquisitions.items[0]?.id||""});
 }
 function attributionChange(i,key,value){setAcquisition(v=>({...v,attributions:v.attributions.map((a,j)=>j===i?{...a,[key]:value}:a)}))}
 function methodChange(value){setAcquisition(v=>({...v,attributionMethod:value,attributions:["first_touch","last_touch"].includes(value)?[{...v.attributions[0],weight:"1.00000000"}]:v.attributions}))}

 async function submit(e){
  e.preventDefault();setSaving(true);setError("");setNotice("");
  try{
   if(form==="channel"){await api("/growth/channels",{method:"POST",body:JSON.stringify(channel)});setNotice("Marketing channel created.")}
   if(form==="campaign"){await api("/growth/campaigns",{method:"POST",body:JSON.stringify(campaign)});setNotice("Campaign created.")}
   if(form==="spend"){
    const r=await api("/growth/spend",{method:"POST",body:JSON.stringify({...spend,city:spend.city||null})});
    setNotice(r.duplicate?"Duplicate source spend recognised; no second row was created.":"Campaign spend saved.");
   }
   if(form==="acquisition"){
    if(acquisition.attributions.some(a=>!a.campaignId))throw new Error("Select a campaign for every attribution row.");
    const r=await api("/growth/acquisitions",{method:"POST",body:JSON.stringify({...acquisition,city:acquisition.city||null,productCategory:acquisition.productCategory||null})});
    setNotice(r.duplicate?"Duplicate acquisition source record recognised.":"Acquisition and attribution saved.");
   }
   if(form==="economics"){
    const r=await api("/growth/economics",{method:"POST",body:JSON.stringify(economic)});
    setNotice(r.duplicate?"Duplicate monthly economics source record recognised.":"Monthly customer economics saved.");
   }
   setForm("");await load();
  }catch(e){setError(e.message)}finally{setSaving(false)}
 }

 async function calculate(e){
  e.preventDefault();setSaving(true);setError("");setNotice("");
  try{
   const r=await api("/growth/metrics/calculate",{method:"POST",body:JSON.stringify({...filter,city:filter.city||null})});
   setMetric(r);setNotice("Cohort metrics calculated and saved as an immutable snapshot.");setTab("metrics");await load();
  }catch(e){setError(e.message)}finally{setSaving(false)}
 }
 async function viewRun(runId){
  setError("");
  try{setMetric(await api("/growth/metrics/runs/"+runId));setTab("metrics")}catch(e){setError(e.message)}
 }
 const value=(camel,snake)=>metric?.[camel]??metric?.[snake]??null;
 const currency=value("currency","currency")||filter.currency;
 const lineage=value("sourceLineage","source_lineage")||{};

 return <section className="page-section">
  <div className="page-heading growth-heading">
   <div><div className="eyebrow">CUSTOMER ACQUISITION ECONOMICS</div><h1>GrowthPayback</h1><p className="muted">Connect campaign spend, attributed acquisitions and observed customer contribution.</p></div>
   {canWrite&&<div className="heading-actions growth-actions">
    <button className="button button-secondary" onClick={()=>open("channel")}>+ Channel</button>
    <button className="button button-secondary" disabled={!channels.items.length} onClick={()=>open("campaign")}>+ Campaign</button>
    <button className="button button-secondary" disabled={!campaigns.items.length} onClick={()=>open("spend")}>+ Spend</button>
    <button className="button button-secondary" disabled={!campaigns.items.length} onClick={()=>open("acquisition")}>+ Acquisition</button>
    <button className="button button-primary" disabled={!acquisitions.items.length} onClick={()=>open("economics")}>+ Monthly economics</button>
   </div>}
  </div>
  <div className="module-summary">
   <div><span className="summary-label">CHANNELS / CAMPAIGNS</span><strong>{loading?"—":channels.total+" / "+campaigns.total}</strong><small>Tenant-scoped marketing structure</small></div>
   <div><span className="summary-label">SPEND / ACQUISITIONS</span><strong>{loading?"—":spends.total+" / "+acquisitions.total}</strong><small>Source-identified input records</small></div>
   <div><span className="summary-label">ECONOMICS / SAVED RUNS</span><strong>{loading?"—":economics.total+" / "+runs.total}</strong><small>Observed records and immutable snapshots</small></div>
  </div>
  {error&&<div className="form-error page-alert" role="alert">{error}</div>}
  {notice&&<div className="success-message page-alert" role="status">{notice}</div>}

  {form&&canWrite&&<form className="inline-form growth-form" onSubmit={submit}>
   <div className="inline-form-title growth-form-title"><div><strong>{{channel:"Create marketing channel",campaign:"Create campaign",spend:"Record campaign spend",acquisition:"Record customer acquisition",economics:"Record monthly customer economics"}[form]}</strong><small>Stable source identifiers support replay-safe ingestion. Customer keys must be pseudonymous, never names, emails or phone numbers.</small></div><button type="button" className="icon-button" aria-label="Close form" onClick={()=>setForm("")}>×</button></div>
   {form==="channel"&&<>
    <label>Channel code<input required maxLength={80} value={channel.channelCode} onChange={e=>setChannel({...channel,channelCode:e.target.value})} placeholder="paid-search"/></label>
    <label>Channel name<input required minLength={2} maxLength={160} value={channel.name} onChange={e=>setChannel({...channel,name:e.target.value})}/></label>
   </>}
   {form==="campaign"&&<>
    <label>Channel<select required value={campaign.channelId} onChange={e=>setCampaign({...campaign,channelId:e.target.value})}><option value="">Choose channel</option>{channels.items.map(x=><option key={x.id} value={x.id}>{x.name} · {x.channel_code}</option>)}</select></label>
    <label>Campaign code<input required maxLength={100} value={campaign.campaignCode} onChange={e=>setCampaign({...campaign,campaignCode:e.target.value})}/></label>
    <label>Campaign name<input required minLength={2} maxLength={180} value={campaign.name} onChange={e=>setCampaign({...campaign,name:e.target.value})}/></label>
   </>}
   {form==="spend"&&<>
    <label>Campaign<select required value={spend.campaignId} onChange={e=>setSpend({...spend,campaignId:e.target.value})}><option value="">Choose campaign</option>{campaigns.items.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
    <label>Source system<input required maxLength={80} value={spend.sourceSystem} onChange={e=>setSpend({...spend,sourceSystem:e.target.value})}/></label>
    <label>Source record ID<input required maxLength={160} value={spend.sourceRecordId} onChange={e=>setSpend({...spend,sourceRecordId:e.target.value})}/></label>
    <label>Spend date<input type="date" required value={spend.occurredOn} onChange={e=>setSpend({...spend,occurredOn:e.target.value})}/></label>
    <label>Amount<input required inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" value={spend.amount} onChange={e=>setSpend({...spend,amount:e.target.value})}/></label>
    <label>Currency<select value={spend.currency} onChange={e=>setSpend({...spend,currency:e.target.value})}>{currencies.map(c=><option key={c}>{c}</option>)}</select></label>
    <label>City<input maxLength={120} value={spend.city} onChange={e=>setSpend({...spend,city:e.target.value})}/></label>
   </>}
   {form==="acquisition"&&<>
    <label>Pseudonymous customer key<input required minLength={8} maxLength={256} autoComplete="off" value={acquisition.pseudonymousCustomerKey} onChange={e=>setAcquisition({...acquisition,pseudonymousCustomerKey:e.target.value})} placeholder="Opaque source key; never direct PII"/></label>
    <label>Source system<input required maxLength={80} value={acquisition.sourceSystem} onChange={e=>setAcquisition({...acquisition,sourceSystem:e.target.value})}/></label>
    <label>Source record ID<input required maxLength={160} value={acquisition.sourceRecordId} onChange={e=>setAcquisition({...acquisition,sourceRecordId:e.target.value})}/></label>
    <label>Acquired on<input type="date" required value={acquisition.acquiredAt} onChange={e=>setAcquisition({...acquisition,acquiredAt:e.target.value})}/></label>
    <label>Attribution method<select value={acquisition.attributionMethod} onChange={e=>methodChange(e.target.value)}>{["first_touch","last_touch","linear","manual"].map(x=><option key={x}>{x}</option>)}</select></label>
    <label>City<input maxLength={120} value={acquisition.city} onChange={e=>setAcquisition({...acquisition,city:e.target.value})}/></label>
    <label>Product category<input maxLength={120} value={acquisition.productCategory} onChange={e=>setAcquisition({...acquisition,productCategory:e.target.value})}/></label>
    <div className="growth-attributions growth-wide"><div className="growth-subhead"><strong>Campaign attribution weights</strong><span>Must total exactly 1.00000000</span></div>
     {acquisition.attributions.map((a,i)=><div className="growth-attribution-row" key={i}>
      <label>Campaign<select required value={a.campaignId} onChange={e=>attributionChange(i,"campaignId",e.target.value)}><option value="">Choose campaign</option>{campaigns.items.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Weight<input required inputMode="decimal" value={a.weight} onChange={e=>attributionChange(i,"weight",e.target.value)}/></label>
      {!["first_touch","last_touch"].includes(acquisition.attributionMethod)&&<button type="button" className="icon-button" aria-label="Remove attribution" disabled={acquisition.attributions.length===1} onClick={()=>setAcquisition(v=>({...v,attributions:v.attributions.filter((_,j)=>i!==j)}))}>×</button>}
     </div>)}
     {!["first_touch","last_touch"].includes(acquisition.attributionMethod)&&<button type="button" className="button button-secondary button-small" disabled={acquisition.attributions.length>=20} onClick={()=>setAcquisition(v=>({...v,attributions:[...v.attributions,{campaignId:"",weight:"0.00000000"}]}))}>+ Add campaign allocation</button>}
    </div>
   </>}
   {form==="economics"&&<>
    <label>Acquisition<select required value={economic.acquisitionId} onChange={e=>setEconomic({...economic,acquisitionId:e.target.value})}><option value="">Choose acquisition</option>{acquisitions.items.map(x=><option key={x.id} value={x.id}>{x.acquired_at} · {x.city||"No city"} · {x.id.slice(0,8)}</option>)}</select></label>
    <label>Source system<input required maxLength={80} value={economic.sourceSystem} onChange={e=>setEconomic({...economic,sourceSystem:e.target.value})}/></label>
    <label>Source record ID<input required maxLength={160} value={economic.sourceRecordId} onChange={e=>setEconomic({...economic,sourceRecordId:e.target.value})}/></label>
    <label>Month<input type="month" required value={economic.monthStart.slice(0,7)} onChange={e=>setEconomic({...economic,monthStart:e.target.value+"-01"})}/></label>
    <label>Subscription revenue<input required inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" value={economic.subscriptionRevenue} onChange={e=>setEconomic({...economic,subscriptionRevenue:e.target.value})}/></label>
    <label>Variable costs<input required inputMode="decimal" pattern="[0-9]+(\.[0-9]{1,2})?" value={economic.variableCosts} onChange={e=>setEconomic({...economic,variableCosts:e.target.value})}/></label>
    <label>Currency<select value={economic.currency} onChange={e=>setEconomic({...economic,currency:e.target.value})}>{currencies.map(c=><option key={c}>{c}</option>)}</select></label>
    <label>Customer state<select value={economic.status} onChange={e=>setEconomic({...economic,status:e.target.value})}><option value="active">Active</option><option value="cancelled">Cancelled</option></select></label>
   </>}
   <div className="growth-wide growth-form-actions"><button className="button button-primary" disabled={saving}>{saving?"Saving…":"Save record"}</button><button type="button" className="button button-secondary" onClick={()=>setForm("")}>Cancel</button></div>
  </form>}

  <div className="data-panel">
   <div className="panel-head"><div className="tab-list" role="tablist" aria-label="GrowthPayback views">
    {[["metrics","Cohort metrics"],["channels","Channels"],["campaigns","Campaigns"],["spend","Spend"],["acquisitions","Acquisitions"],["economics","Monthly economics"],["history","Metric history"]].map(([v,t])=><button key={v} className={"tab-button "+(tab===v?"selected":"")} role="tab" aria-selected={tab===v} onClick={()=>setTab(v)}>{t}</button>)}
   </div><button className="button button-secondary button-small" onClick={load}>↻ Refresh</button></div>

   {tab==="metrics"&&<div className="growth-content">
    <form className="growth-metric-form" onSubmit={calculate}>
     <label>Campaign<select required value={filter.campaignId} onChange={e=>setFilter({...filter,campaignId:e.target.value})}><option value="">Choose campaign</option>{campaigns.items.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
     <label>Acquisition start<input type="date" required value={filter.acquisitionPeriodStart} onChange={e=>setFilter({...filter,acquisitionPeriodStart:e.target.value})}/></label>
     <label>Acquisition end<input type="date" required value={filter.acquisitionPeriodEnd} onChange={e=>setFilter({...filter,acquisitionPeriodEnd:e.target.value})}/></label>
     <label>Contribution month<input type="month" required value={filter.contributionMonth.slice(0,7)} onChange={e=>setFilter({...filter,contributionMonth:e.target.value+"-01"})}/></label>
     <label>Currency<select value={filter.currency} onChange={e=>setFilter({...filter,currency:e.target.value})}>{currencies.map(c=><option key={c}>{c}</option>)}</select></label>
     <label>City (optional)<input maxLength={120} value={filter.city} onChange={e=>setFilter({...filter,city:e.target.value})} placeholder="All cities"/></label>
     <button className="button button-primary" disabled={!canWrite||saving||!campaigns.items.length}>{saving?"Calculating…":"Calculate cohort metrics"}</button>
    </form>
    {metric?<div className="growth-result">
     <div className="growth-result-heading"><div><div className="eyebrow">SAVED SNAPSHOT · {shown(value("formulaVersion","formula_version"))}</div><h2>{shown(value("campaignName","campaign_name")||campaigns.items.find(x=>x.id===metric.campaignId)?.name)}</h2><p className="muted">{metric.periods?metric.periods.acquisitionStart+" – "+metric.periods.acquisitionEnd+" · "+metric.periods.contributionMonth:shown(metric.acquisition_period_start)+" – "+shown(metric.acquisition_period_end)} · {currency}</p></div><span className="status-chip active">SAVED</span></div>
     <div className="growth-metric-grid">
      <Metric title="ATTRIBUTED SPEND" value={money(value("attributedSpend","attributed_spend"),currency)} note={shown(value("foreignCurrencySpendRecordCount","foreign_currency_spend_records"))+" foreign-currency rows excluded"}/>
      <Metric title="ACQUIRED EQUIVALENTS" value={shown(value("acquiredCustomerEquivalents","acquired_customer_equivalents"))}/>
      <Metric title="CUSTOMER ACQUISITION COST" value={money(value("customerAcquisitionCost","customer_acquisition_cost"),currency)}/>
      <Metric title="MONTHLY CONTRIBUTION / ACTIVE" value={money(value("monthlyContributionPerActiveCustomer","monthly_contribution_per_active_customer"),currency)}/>
      <Metric title="CAC PAYBACK" value={value("cacPaybackMonths","cac_payback_months")===null?"—":value("cacPaybackMonths","cac_payback_months")+" months"} note="Only with positive contribution"/>
      <Metric title="RECORDED RETENTION" value={value("recordedRetentionRate","recorded_retention_rate")===null?"—":value("recordedRetentionRate","recorded_retention_rate")+"%"} note="Active ÷ known active + cancelled"/>
      <Metric title="ECONOMICS COVERAGE" value={value("monthlyEconomicsCoverageRate","monthly_economics_coverage_rate")===null?"—":value("monthlyEconomicsCoverageRate","monthly_economics_coverage_rate")+"%"}/>
      <Metric title="WEIGHTED CONTRIBUTION" value={money(value("weightedMonthlyContribution","weighted_monthly_contribution"),currency)}/>
      <Metric title="MISSING ECONOMICS" value={shown(value("missingEconomicsEquivalents","missing_economics_equivalents"))}/>
     </div>
     <div className="growth-detail-strip"><span>Active equivalents: {shown(value("activeCustomerEquivalents","active_customer_equivalents"))}</span><span>Cancelled equivalents: {shown(value("cancelledCustomerEquivalents","cancelled_customer_equivalents"))}</span><span>Foreign-currency economics excluded: {shown(value("foreignCurrencyEconomicsRecordCount","foreign_currency_economics_records"))}</span></div>
     <details className="ops-evidence"><summary>Formula boundaries and source lineage</summary><pre>{JSON.stringify({limitations:metric.limitations||"See API contracts for formula boundaries.",sourceLineage:lineage},null,2)}</pre></details>
    </div>:<div className="empty-state"><div className="empty-icon">↗</div><h3>No cohort snapshot selected</h3><p>Select a campaign, acquisition window, contribution month and currency to calculate a saved snapshot.</p></div>}
   </div>}

   {tab==="channels"&&<div className="table-wrap"><table><thead><tr><th>CHANNEL CODE</th><th>CHANNEL NAME</th><th>STATUS</th><th>CREATED</th></tr></thead><tbody>{channels.items.map(x=><tr key={x.id}><td>{x.channel_code}</td><td><strong>{x.name}</strong></td><td>{x.status}</td><td>{dateTime(x.created_at)}</td></tr>)}</tbody></table>{!channels.items.length&&<div className="table-state">No marketing channels have been created.</div>}</div>}
   {tab==="campaigns"&&<div className="table-wrap"><table><thead><tr><th>CAMPAIGN</th><th>CODE</th><th>CHANNEL</th><th>STATUS</th><th>CREATED</th></tr></thead><tbody>{campaigns.items.map(x=><tr key={x.id}><td><strong>{x.name}</strong></td><td>{x.campaign_code}</td><td>{x.channel_name}</td><td>{x.status}</td><td>{dateTime(x.created_at)}</td></tr>)}</tbody></table>{!campaigns.items.length&&<div className="table-state">No campaigns. Create a channel first.</div>}</div>}
   {tab==="spend"&&<div className="table-wrap"><table><thead><tr><th>DATE</th><th>CAMPAIGN</th><th>SOURCE</th><th>AMOUNT</th><th>CITY</th></tr></thead><tbody>{spends.items.map(x=><tr key={x.id}><td>{x.occurred_on}</td><td>{x.campaign_name}</td><td><strong>{x.source_record_id}</strong><small className="cell-sub">{x.source_system}</small></td><td>{x.currency} {x.amount}</td><td>{shown(x.city)}</td></tr>)}</tbody></table>{!spends.items.length&&<div className="table-state">No spend records.</div>}</div>}
   {tab==="acquisitions"&&<div className="table-wrap"><table><thead><tr><th>ACQUIRED</th><th>CITY</th><th>CATEGORY</th><th>METHOD</th><th>CAMPAIGN ALLOCATIONS</th></tr></thead><tbody>{acquisitions.items.map(x=><tr key={x.id}><td>{x.acquired_at}</td><td>{shown(x.city)}</td><td>{shown(x.product_category)}</td><td>{x.attribution_method.replaceAll("_"," ")}</td><td>{x.attributed_campaign_count}</td></tr>)}</tbody></table>{!acquisitions.items.length&&<div className="table-state">No acquisitions yet.</div>}</div>}
   {tab==="economics"&&<div className="table-wrap"><table><thead><tr><th>MONTH</th><th>ACQUISITION</th><th>REVENUE</th><th>VARIABLE COSTS</th><th>CONTRIBUTION</th><th>STATUS</th></tr></thead><tbody>{economics.items.map(x=><tr key={x.id}><td>{x.month_start}</td><td>{x.acquisition_id.slice(0,8)}</td><td>{x.currency} {x.subscription_revenue}</td><td>{x.currency} {x.variable_costs}</td><td>{x.currency} {difference(x.subscription_revenue,x.variable_costs)}</td><td>{x.status}</td></tr>)}</tbody></table>{!economics.items.length&&<div className="table-state">No monthly economics records.</div>}</div>}
   {tab==="history"&&<div className="table-wrap"><table><thead><tr><th>CAMPAIGN</th><th>ACQUISITION WINDOW</th><th>MONTH</th><th>CAC</th><th>PAYBACK</th><th>RETENTION</th><th>CREATED</th><th></th></tr></thead><tbody>{runs.items.map(x=><tr key={x.id}><td>{x.campaign_name}</td><td>{x.acquisition_period_start} – {x.acquisition_period_end}</td><td>{x.contribution_month}</td><td>{money(x.customer_acquisition_cost,x.currency)}</td><td>{x.cac_payback_months===null?"—":x.cac_payback_months+" mo"}</td><td>{x.recorded_retention_rate===null?"—":x.recorded_retention_rate+"%"}</td><td>{dateTime(x.created_at)}</td><td><button className="table-action" onClick={()=>viewRun(x.id)}>View</button></td></tr>)}</tbody></table>{!runs.items.length&&<div className="table-state">No metric runs saved.</div>}</div>}
   {loading&&<div className="table-state">Refreshing GrowthPayback records…</div>}
   <div className="panel-foot"><span>Formula versioned · Immutable snapshots · Source lineage</span><span>Exact currency match · No FX</span></div>
  </div>
  <div className="notice"><span className="notice-mark">i</span><div><strong>Interpretation boundary</strong><p>Attribution allocates credit; it does not prove causation. CAC divides campaign spend by attributed customer equivalents. Payback is only shown for positive monthly contribution. Missing and foreign-currency records are disclosed rather than silently treated as churn. Each row represents one acquisition event: this version does not deduplicate different source records by customer key, so the source must prevent duplicate new-customer events. Do not enter direct customer identifiers.</p></div></div>
 </section>;
}
