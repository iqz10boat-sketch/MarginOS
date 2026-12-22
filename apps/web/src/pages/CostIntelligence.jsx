import {useEffect,useMemo,useState} from "react";
import {api} from "../api.js";
import {useAuth} from "../auth.jsx";

const types=["delivery","pickup","repair","service_visit","vehicle_trip","fulfilled_order"];
const dateNow=()=>new Date().toISOString().slice(0,10);
const monthStart=()=>dateNow().slice(0,8)+"01";
const newActivity=()=>({
  sourceSystem:"manual-operations",sourceRecordId:"activity-"+crypto.randomUUID(),
  activityType:"delivery",status:"completed",activityTimestamp:new Date().toISOString(),
  completedAt:new Date().toISOString(),city:"",warehouse:"",vendorId:"",productCategory:""
});
const newCost=()=>({
  sourceSystem:"manual-finance",sourceRecordId:"cost-"+crypto.randomUUID(),occurredOn:dateNow(),
  category:"delivery_partner",description:"",amount:"0.00",currency:"INR",costScope:"shared",
  activityType:"delivery",activityId:"",allocationBasis:"completed_activities",city:"",warehouse:"",vendorId:""
});

export default function CostIntelligence(){
  const {session}=useAuth();
  const canWrite=["tenant_owner","platform_admin","finance_admin","operations_manager"].includes(session?.tenant?.role);
  const [tab,setTab]=useState("metrics");
  const [activities,setActivities]=useState({items:[],total:0});
  const [records,setRecords]=useState({items:[],total:0});
  const [budgets,setBudgets]=useState({items:[],total:0});
  const [runs,setRuns]=useState({items:[],total:0});
  const [metric,setMetric]=useState(null);
  const [form,setForm]=useState("");
  const [activityDraft,setActivityDraft]=useState(newActivity);
  const [costDraft,setCostDraft]=useState(newCost);
  const [budgetDraft,setBudgetDraft]=useState({city:"",activityType:"delivery",periodStart:monthStart(),periodEnd:dateNow(),currency:"INR",plannedAmount:"0.00"});
  const [filters,setFilters]=useState({city:"",activityType:"delivery",periodStart:monthStart(),periodEnd:dateNow(),currency:"INR"});
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");

  async function load(){
    setLoading(true);setError("");
    try{
      const [a,c,b,r]=await Promise.all([
        api("/costs/activities?page=1&limit=100"),
        api("/costs/records?page=1&limit=100"),
        api("/costs/budgets?page=1&limit=100"),
        api("/costs/metrics/runs?page=1&limit=50")
      ]);
      setActivities(a);setRecords(c);setBudgets(b);setRuns(r);
    }catch(err){setError(err.message);}
    finally{setLoading(false);}
  }
  useEffect(()=>{load();},[]);
  const completedCount=useMemo(()=>activities.items.filter(item=>item.status==="completed").length,[activities]);
  const directActivityOptions=useMemo(()=>activities.items.filter(item=>item.activity_type===costDraft.activityType),[activities,costDraft.activityType]);

  async function submit(event){
    event.preventDefault();setSaving(true);setError("");setMessage("");
    try{
      if(form==="activity"){
        await api("/costs/activities",{method:"POST",body:JSON.stringify({
          ...activityDraft,
          completedAt:activityDraft.status==="completed"?activityDraft.completedAt:null,
          city:activityDraft.city||null,warehouse:activityDraft.warehouse||null,
          vendorId:activityDraft.vendorId||null,productCategory:activityDraft.productCategory||null
        })});
        setMessage("Operational activity saved.");
      }else if(form==="cost"){
        await api("/costs/records",{method:"POST",body:JSON.stringify({
          ...costDraft,
          activityId:costDraft.costScope==="direct"?costDraft.activityId:null,
          allocationBasis:costDraft.costScope==="shared"?"completed_activities":null,
          city:costDraft.city||null,warehouse:costDraft.warehouse||null,vendorId:costDraft.vendorId||null
        })});
        setMessage("Cost record saved with source identity and direct/shared classification.");
      }else if(form==="budget"){
        await api("/costs/budgets",{method:"POST",body:JSON.stringify({...budgetDraft,city:budgetDraft.city||null})});
        setMessage("Planned cost budget saved.");
      }
      setForm("");await load();
    }catch(err){setError(err.message);}
    finally{setSaving(false);}
  }

  async function calculate(event){
    event.preventDefault();setSaving(true);setError("");setMessage("");
    try{
      const result=await api("/costs/metrics/calculate",{method:"POST",body:JSON.stringify({...filters,city:filters.city||null})});
      setMetric(result);setMessage("Cost metric snapshot calculated and saved with its source lineage.");await load();
    }catch(err){setError(err.message);}
    finally{setSaving(false);}
  }

  return <section className="page-section">
    <div className="page-heading">
      <div><div className="eyebrow">OPERATIONAL ECONOMICS</div><h1>Cost Intelligence</h1><p className="muted">Attribute direct and shared operating costs to completed business activities.</p></div>
      <div className="heading-actions"><span className="status-chip active">COST API CONNECTED</span>
        {canWrite&&<><button className="button button-primary" onClick={()=>{setForm("activity");setActivityDraft(newActivity());}}>+ Add activity</button><button className="button button-secondary" onClick={()=>{setForm("cost");setCostDraft(newCost());}}>+ Add cost</button></>}
      </div>
    </div>
    <div className="module-summary">
      <div><span className="summary-label">ACTIVITY RECORDS</span><strong>{loading?"—":activities.total}</strong><small>{completedCount} completed in current list</small></div>
      <div><span className="summary-label">COST RECORDS</span><strong>{loading?"—":records.total}</strong><small>Direct and shared source rows</small></div>
      <div><span className="summary-label">SAVED METRIC RUNS</span><strong>{loading?"—":runs.total}</strong><small>Versioned calculation snapshots</small></div>
    </div>
    {error&&<div className="form-error page-alert" role="alert">{error}</div>}
    {message&&<div className="success-message page-alert" role="status">{message}</div>}

    {form&&canWrite&&<form className="inline-form cost-form" onSubmit={submit}>
      <div className="inline-form-title"><div><strong>{form==="activity"?"Record operational activity":form==="cost"?"Record operating cost":"Create planned cost budget"}</strong><small>Stable source identifiers make ingestion idempotent.</small></div><button type="button" className="icon-button" onClick={()=>setForm("")}>×</button></div>
      {form==="activity"&&<>
        <label>Source system<input required maxLength={80} value={activityDraft.sourceSystem} onChange={e=>setActivityDraft({...activityDraft,sourceSystem:e.target.value})}/></label>
        <label>Source record ID<input required maxLength={160} value={activityDraft.sourceRecordId} onChange={e=>setActivityDraft({...activityDraft,sourceRecordId:e.target.value})}/></label>
        <label>Activity type<select value={activityDraft.activityType} onChange={e=>setActivityDraft({...activityDraft,activityType:e.target.value})}>{types.map(item=><option key={item}>{item}</option>)}</select></label>
        <label>Status<select value={activityDraft.status} onChange={e=>setActivityDraft({...activityDraft,status:e.target.value,completedAt:e.target.value==="completed"?new Date().toISOString():null})}><option value="completed">Completed</option><option value="failed">Failed</option><option value="cancelled">Cancelled</option><option value="in_progress">In progress</option></select></label>
        <label>Activity time<input type="datetime-local" required value={activityDraft.activityTimestamp.slice(0,16)} onChange={e=>setActivityDraft({...activityDraft,activityTimestamp:new Date(e.target.value).toISOString()})}/></label>
        {activityDraft.status==="completed"&&<label>Completed at<input type="datetime-local" required value={(activityDraft.completedAt||"").slice(0,16)} onChange={e=>setActivityDraft({...activityDraft,completedAt:new Date(e.target.value).toISOString()})}/></label>}
        <label>City<input maxLength={120} value={activityDraft.city} onChange={e=>setActivityDraft({...activityDraft,city:e.target.value})}/></label>
        <label>Warehouse<input maxLength={120} value={activityDraft.warehouse} onChange={e=>setActivityDraft({...activityDraft,warehouse:e.target.value})}/></label>
        <label>Product category<input maxLength={120} value={activityDraft.productCategory} onChange={e=>setActivityDraft({...activityDraft,productCategory:e.target.value})}/></label>
      </>}
      {form==="cost"&&<>
        <label>Source system<input required maxLength={80} value={costDraft.sourceSystem} onChange={e=>setCostDraft({...costDraft,sourceSystem:e.target.value})}/></label>
        <label>Source record ID<input required maxLength={160} value={costDraft.sourceRecordId} onChange={e=>setCostDraft({...costDraft,sourceRecordId:e.target.value})}/></label>
        <label>Occurred on<input type="date" required value={costDraft.occurredOn} onChange={e=>setCostDraft({...costDraft,occurredOn:e.target.value})}/></label>
        <label>Category<input required maxLength={100} value={costDraft.category} onChange={e=>setCostDraft({...costDraft,category:e.target.value})}/></label>
        <label>Amount<input required inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={costDraft.amount} onChange={e=>setCostDraft({...costDraft,amount:e.target.value})}/></label>
        <label>Currency<select value={costDraft.currency} onChange={e=>setCostDraft({...costDraft,currency:e.target.value})}><option>INR</option><option>USD</option><option>EUR</option></select></label>
        <label>Cost scope<select value={costDraft.costScope} onChange={e=>setCostDraft({...costDraft,costScope:e.target.value})}><option value="shared">Shared pool</option><option value="direct">Direct activity</option></select></label>
        <label>Activity type<select value={costDraft.activityType} onChange={e=>setCostDraft({...costDraft,activityType:e.target.value})}>{types.map(item=><option key={item}>{item}</option>)}</select></label>
        {costDraft.costScope==="direct"&&<label>Linked activity<select required value={costDraft.activityId} onChange={e=>setCostDraft({...costDraft,activityId:e.target.value})}><option value="">Select activity</option>{directActivityOptions.map(item=><option key={item.id} value={item.id}>{item.activity_type} · {item.source_record_id} · {item.status}</option>)}</select></label>}
        <label>City<input maxLength={120} value={costDraft.city} onChange={e=>setCostDraft({...costDraft,city:e.target.value})}/></label>
        <label>Warehouse<input maxLength={120} value={costDraft.warehouse} onChange={e=>setCostDraft({...costDraft,warehouse:e.target.value})}/></label>
        <label className="cost-description">Description<input maxLength={240} value={costDraft.description} onChange={e=>setCostDraft({...costDraft,description:e.target.value})}/></label>
      </>}
      {form==="budget"&&<>
        <label>Activity type<select value={budgetDraft.activityType} onChange={e=>setBudgetDraft({...budgetDraft,activityType:e.target.value})}>{types.map(item=><option key={item}>{item}</option>)}</select></label>
        <label>City<input value={budgetDraft.city} onChange={e=>setBudgetDraft({...budgetDraft,city:e.target.value})}/></label>
        <label>Period start<input type="date" value={budgetDraft.periodStart} onChange={e=>setBudgetDraft({...budgetDraft,periodStart:e.target.value})}/></label>
        <label>Period end<input type="date" value={budgetDraft.periodEnd} onChange={e=>setBudgetDraft({...budgetDraft,periodEnd:e.target.value})}/></label>
        <label>Currency<select value={budgetDraft.currency} onChange={e=>setBudgetDraft({...budgetDraft,currency:e.target.value})}><option>INR</option><option>USD</option><option>EUR</option></select></label>
        <label>Planned amount<input inputMode="decimal" pattern="\d+(\.\d{1,2})?" value={budgetDraft.plannedAmount} onChange={e=>setBudgetDraft({...budgetDraft,plannedAmount:e.target.value})}/></label>
      </>}
      <button className="button button-primary" disabled={saving}>{saving?"Saving…":"Save record"}</button>
    </form>}

    <div className="data-panel">
      <div className="panel-head">
        <div className="tab-list" role="tablist" aria-label="Cost Intelligence views">
          {["metrics","activities","records","budgets"].map(item=><button key={item} className={"tab-button "+(tab===item?"selected":"")} role="tab" aria-selected={tab===item} onClick={()=>setTab(item)}>{item==="metrics"?"Unit economics":item.charAt(0).toUpperCase()+item.slice(1)}</button>)}
        </div>
        <div className="ops-actions">{tab==="metrics"&&canWrite&&<button className="button button-secondary button-small" onClick={()=>setForm("budget")}>+ Add budget</button>}<button className="button button-secondary button-small" onClick={load}>↻ Refresh</button></div>
      </div>
      {tab==="metrics"?<div className="cost-metric-content">
        <form className="cost-filter-form" onSubmit={calculate}>
          <label>Activity type<select value={filters.activityType} onChange={e=>setFilters({...filters,activityType:e.target.value})}>{types.map(item=><option key={item}>{item}</option>)}</select></label>
          <label>City (optional)<input value={filters.city} onChange={e=>setFilters({...filters,city:e.target.value})} placeholder="All cities"/></label>
          <label>Period start<input type="date" required value={filters.periodStart} onChange={e=>setFilters({...filters,periodStart:e.target.value})}/></label>
          <label>Period end<input type="date" required value={filters.periodEnd} onChange={e=>setFilters({...filters,periodEnd:e.target.value})}/></label>
          <label>Currency<select value={filters.currency} onChange={e=>setFilters({...filters,currency:e.target.value})}><option>INR</option><option>USD</option><option>EUR</option></select></label>
          <button className="button button-primary" disabled={saving||!canWrite}>{saving?"Calculating…":"Calculate metric"}</button>
        </form>
        {metric&&<div className="cost-result">
          <div className="cost-result-head"><div><div className="eyebrow">SAVED SNAPSHOT · {metric.formulaVersion}</div><h2>{metric.costPerCompletedActivity===null?"No completed denominator":"Cost per completed "+metric.dimensions.activityType.replaceAll("_"," ")}</h2><p className="muted">{metric.period.start} to {metric.period.end} · {metric.dimensions.city||"All cities"} · {metric.dimensions.currency}</p></div><span className={"status-chip "+(metric.status==="calculated"?"active":"warning")}>{metric.status.replaceAll("_"," ")}</span></div>
          <div className="cost-result-grid">
            <div><small>DIRECT COST</small><strong>{metric.dimensions.currency} {metric.directCost}</strong></div>
            <div><small>SHARED COST</small><strong>{metric.dimensions.currency} {metric.sharedCost}</strong></div>
            <div><small>TOTAL COST</small><strong>{metric.dimensions.currency} {metric.totalAttributableCost}</strong></div>
            <div><small>COMPLETED ACTIVITIES</small><strong>{metric.completedActivityCount}</strong></div>
            <div><small>COST PER COMPLETED</small><strong>{metric.costPerCompletedActivity===null?"—":metric.dimensions.currency+" "+metric.costPerCompletedActivity}</strong></div>
            <div><small>ACTUAL − PLANNED</small><strong>{metric.costVariance===null?"No budget":metric.dimensions.currency+" "+metric.costVariance}</strong></div>
          </div>
          <div className="cost-contributors"><strong>Cost contributors</strong>{metric.contributors.map(item=><div key={item.category}><span>{item.category}</span><b>{metric.dimensions.currency} {item.amount}</b></div>)}</div>
          <p className="muted cost-formula">{metric.formula}. Failed/cancelled activities are excluded from the denominator. {metric.foreignCurrencyRecordCount} records in other currencies were excluded; no FX conversion is performed.</p>
          <details className="ops-evidence"><summary>Calculation assumptions and source lineage</summary><pre>{JSON.stringify({inclusionPolicy:metric.inclusionPolicy,sourceLineage:metric.sourceLineage},null,2)}</pre></details>
        </div>}
        {runs.items.length>0&&<div className="cost-history"><h3>Recent metric runs</h3><div className="table-wrap"><table><thead><tr><th>ACTIVITY</th><th>PERIOD</th><th>CURRENCY</th><th>COMPLETED</th><th>UNIT COST</th><th>CREATED</th></tr></thead><tbody>{runs.items.map(item=><tr key={item.id}><td>{item.activity_type}</td><td>{item.period_start} – {item.period_end}</td><td>{item.currency}</td><td>{item.completed_activity_count}</td><td>{item.cost_per_completed_activity?item.currency+" "+item.cost_per_completed_activity:"—"}</td><td>{new Date(item.created_at).toLocaleString()}</td></tr>)}</tbody></table></div></div>}
      </div>:loading?<div className="table-state">Loading cost records…</div>:tab==="activities"?<div className="table-wrap"><table><thead><tr><th>SOURCE RECORD</th><th>TYPE</th><th>STATUS</th><th>ACTIVITY TIME</th><th>COMPLETED AT</th><th>CITY</th></tr></thead><tbody>{activities.items.map(item=><tr key={item.id}><td><strong>{item.source_record_id}</strong><small className="cell-sub">{item.source_system}</small></td><td>{item.activity_type}</td><td><span className="status-chip neutral">{item.status}</span></td><td>{new Date(item.activity_timestamp).toLocaleString()}</td><td>{item.completed_at?new Date(item.completed_at).toLocaleString():"—"}</td><td>{item.city||"—"}</td></tr>)}</tbody></table></div>:tab==="records"?<div className="table-wrap"><table><thead><tr><th>SOURCE RECORD</th><th>CATEGORY</th><th>SCOPE</th><th>ACTIVITY</th><th>AMOUNT</th><th>DATE</th><th>CITY</th></tr></thead><tbody>{records.items.map(item=><tr key={item.id}><td><strong>{item.source_record_id}</strong><small className="cell-sub">{item.source_system}</small></td><td>{item.category}</td><td><span className="status-chip neutral">{item.cost_scope}</span></td><td>{item.activity_type}</td><td>{item.currency} {item.amount}</td><td>{item.occurred_on}</td><td>{item.city||"—"}</td></tr>)}</tbody></table></div>:<div className="table-wrap"><table><thead><tr><th>ACTIVITY</th><th>PERIOD</th><th>CURRENCY</th><th>PLANNED COST</th><th>CITY</th></tr></thead><tbody>{budgets.items.map(item=><tr key={item.id}><td>{item.activity_type}</td><td>{item.period_start} – {item.period_end}</td><td>{item.currency}</td><td>{item.currency} {item.planned_amount}</td><td>{item.city||"All cities"}</td></tr>)}</tbody></table></div>}
      <div className="panel-foot"><span>Versioned formulas · Stored source IDs</span><span>Exact currency match · No automatic FX</span></div>
    </div>
    <div className="notice"><span className="notice-mark">i</span><div><strong>Calculation boundary</strong><p>Cost per completed activity is total selected direct and shared cost divided by activities completed inside the chosen period. Shared pool allocation currently uses completed-activity counts only. This is a descriptive metric, not causal cost analysis.</p></div></div>
  </section>;
}
