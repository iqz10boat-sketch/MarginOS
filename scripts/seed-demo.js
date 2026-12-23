import {randomUUID} from "node:crypto";

const apiBase=(process.env.MARGINOS_API_URL??"http://localhost:4000/api/v1").replace(/\/$/,"");
const email=process.env.MARGINOS_DEMO_EMAIL;
const password=process.env.MARGINOS_DEMO_PASSWORD;
const prefix="SYN-"+randomUUID().replaceAll("-","").slice(0,16);
if(!email||!password||password.length<12){
  console.error("Set MARGINOS_DEMO_EMAIL and MARGINOS_DEMO_PASSWORD (minimum 12 characters).");
  process.exit(1);
}
let accessToken;

async function request(path,{method="GET",body,headers={}}={}){
  const h=new Headers(headers);
  if(accessToken)h.set("Authorization","Bearer "+accessToken);
  if(body!==undefined)h.set("Content-Type","application/json");
  const response=await fetch(apiBase+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error("HTTP "+response.status+" "+method+" "+path+": "+(payload.error?.message??payload.message??"request failed"));
  return payload.data??payload;
}

async function main(){
  const session=await request("/auth/login",{method:"POST",body:{email,password}});
  accessToken=session.accessToken;
  const vendor=await request("/vendors",{method:"POST",body:{
    name:"Synthetic Fleet Vendor "+prefix,taxId:null,
    email:"accounts+"+prefix.toLowerCase()+"@example.test",defaultCurrency:"INR"
  }});
  const po=await request("/purchase-orders",{method:"POST",body:{
    vendorId:vendor.id,poNumber:prefix+"-PO",orderDate:"2026-12-22",currency:"INR",
    lines:[{description:"Synthetic last-mile delivery service",quantity:"10.0000",unitPrice:"100.0000"}]
  }});
  const line=po.lines[0];
  await request("/goods-received",{method:"POST",body:{
    purchaseOrderId:po.id,receiptNumber:prefix+"-GRN",
    lines:[{purchaseOrderLineId:line.id,acceptedQuantity:"8.0000",rejectedQuantity:"0.0000"}]
  }});
  const invoice=await request("/invoices",{method:"POST",body:{
    vendorId:vendor.id,purchaseOrderId:po.id,invoiceNumber:prefix+"-INV",
    invoiceDate:"2026-12-22",currency:"INR",subtotal:"945.00",taxTotal:"0.00",
    additionalCharges:"0.00",totalAmount:"945.00",
    lines:[{purchaseOrderLineId:line.id,description:"Synthetic last-mile delivery service",quantity:"9.0000",unitPrice:"105.0000",taxAmount:"0.00"}]
  }});
  const reconciliation=await request("/invoices/"+invoice.id+"/reconcile",{
    method:"POST",headers:{"Idempotency-Key":prefix+"-reconcile"},body:{}
  });
  console.log("Synthetic SpendGuard demo created; this is not actual company data.");
  console.log(JSON.stringify({vendorId:vendor.id,purchaseOrderId:po.id,invoiceId:invoice.id,
    reconciliationId:reconciliation.id,reconciliationStatus:reconciliation.status},null,2));
}
main().catch(error=>{console.error("Demo seed failed:",error.message);process.exitCode=1;});
