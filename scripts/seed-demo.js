import { randomUUID } from "node:crypto";

const apiBase=(process.env.MARGINOS_API_URL??"http://localhost:4000/api/v1").replace(/\/$/,"");
const email=process.env.MARGINOS_DEMO_EMAIL;
const password=process.env.MARGINOS_DEMO_PASSWORD;
const prefix="SYN-"+randomUUID().replaceAll("-","").slice(0,12);
const sourceSystem="marginos-demo-"+prefix.toLowerCase();

if(!email||!password||password.length<12){
  console.error("Set MARGINOS_DEMO_EMAIL and MARGINOS_DEMO_PASSWORD (minimum 12 characters).");
  process.exit(1);
}
let accessToken;
async function request(path,{method="GET",body,headers={}}={}){
  const requestHeaders=new Headers(headers);
  if(accessToken)requestHeaders.set("Authorization","Bearer "+accessToken);
  if(body!==undefined)requestHeaders.set("Content-Type","application/json");
  const response=await fetch(apiBase+path,{
    method,headers:requestHeaders,body:body===undefined?undefined:JSON.stringify(body),
    signal:AbortSignal.timeout(45_000)
  });
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error("HTTP "+response.status+" "+method+" "+path+": "+(payload.error?.message??payload.message??"request failed"));
  return payload.data??payload;
}
function csvCell(value){
  const text=String(value??"");
  return /[",\r\n]/.test(text)?'"'+text.replaceAll('"','""')+'"':text;
}
function toCsv(rows){
  if(!rows.length)throw new Error("Cannot create an empty demo import");
  const headers=Object.keys(rows[0]);
  return [headers.map(csvCell).join(","),...rows.map(row=>headers.map(key=>csvCell(row[key])).join(","))].join("\r\n")+"\r\n";
}
async function importBatch(sourceType,rows){
  const staged=await request("/imports/batches",{method:"POST",body:{
    sourceType,fileName:prefix+"-"+sourceType+".csv",csvText:toCsv(rows)
  }});
  if(staged.status!=="ready"||staged.invalidRowCount!==0){
    throw new Error(sourceType+" import did not validate: "+JSON.stringify(staged.rows?.flatMap(row=>row.errors??[])));
  }
  const committed=await request("/imports/batches/"+staged.id+"/commit",{method:"POST",body:{}});
  if(committed.status!=="committed"||committed.committedRowCount!==rows.length){
    throw new Error(sourceType+" import did not commit every row: "+JSON.stringify(committed));
  }
  const detail=await request("/imports/batches/"+staged.id);
  const targetIds=detail.rows.map(row=>row.targetRecordId);
  if(targetIds.some(id=>!id))throw new Error(sourceType+" import returned a row without a target record ID");
  return {batchId:staged.id,targetIds};
}
async function reconcileInvoice(invoiceId,label){
  return request("/invoices/"+invoiceId+"/reconcile",{
    method:"POST",headers:{"Idempotency-Key":prefix+"-"+label+"-reconcile"},body:{}
  });
}
async function main(){
  const session=await request("/auth/login",{method:"POST",body:{email,password}});
  accessToken=session.accessToken;
  const vendor=await importBatch("spend_vendor",[{
    sourceSystem,sourceRecordId:prefix+"-vendor-001",name:"Synthetic Maintenance Partner "+prefix,
    taxId:"",defaultCurrency:"INR",email:"finance+"+prefix.toLowerCase()+"@example.test"
  }]);
  const purchaseOrders=await importBatch("spend_purchase_order",[
    {sourceSystem,sourceRecordId:prefix+"-po-match",vendorSourceRecordId:prefix+"-vendor-001",
     poNumber:prefix+"-PO-MATCH",orderDate:"2026-12-01",currency:"INR",
     linesJson:JSON.stringify([{lineId:"line-match",description:"Synthetic refurbishment service",quantity:"5.0000",unitPrice:"100.0000"}])},
    {sourceSystem,sourceRecordId:prefix+"-po-review",vendorSourceRecordId:prefix+"-vendor-001",
     poNumber:prefix+"-PO-REVIEW",orderDate:"2026-12-01",currency:"INR",
     linesJson:JSON.stringify([{lineId:"line-review",description:"Synthetic last-mile service",quantity:"10.0000",unitPrice:"100.0000"}])}
  ]);
  const receipts=await importBatch("spend_goods_receipt",[
    {sourceSystem,sourceRecordId:prefix+"-grn-match",purchaseOrderSourceRecordId:prefix+"-po-match",
     receiptNumber:prefix+"-GRN-MATCH",receivedAt:"2026-12-02T10:00:00Z",
     linesJson:JSON.stringify([{sourceLineId:"line-match",acceptedQuantity:"5.0000",rejectedQuantity:"0.0000"}])},
    {sourceSystem,sourceRecordId:prefix+"-grn-review",purchaseOrderSourceRecordId:prefix+"-po-review",
     receiptNumber:prefix+"-GRN-REVIEW",receivedAt:"2026-12-02T11:00:00Z",
     linesJson:JSON.stringify([{sourceLineId:"line-review",acceptedQuantity:"8.0000",rejectedQuantity:"1.0000"}])}
  ]);
  const invoices=await importBatch("spend_invoice",[
    {sourceSystem,sourceRecordId:prefix+"-invoice-match",vendorSourceRecordId:prefix+"-vendor-001",
     purchaseOrderSourceRecordId:prefix+"-po-match",invoiceNumber:prefix+"-INV-MATCH",invoiceDate:"2026-12-03",
     currency:"INR",subtotal:"500.00",taxTotal:"0.00",additionalCharges:"0.00",totalAmount:"500.00",
     linesJson:JSON.stringify([{sourceLineId:"line-match",description:"Synthetic refurbishment service",quantity:"5.0000",unitPrice:"100.0000",taxAmount:"0.00"}])},
    {sourceSystem,sourceRecordId:prefix+"-invoice-review",vendorSourceRecordId:prefix+"-vendor-001",
     purchaseOrderSourceRecordId:prefix+"-po-review",invoiceNumber:prefix+"-INV-REVIEW",invoiceDate:"2026-12-03",
     currency:"INR",subtotal:"945.00",taxTotal:"0.00",additionalCharges:"0.00",totalAmount:"945.00",
     linesJson:JSON.stringify([{sourceLineId:"line-review",description:"Synthetic last-mile service",quantity:"9.0000",unitPrice:"105.0000",taxAmount:"0.00"}])}
  ]);
  const [matched,needsReview]=await Promise.all([
    reconcileInvoice(invoices.targetIds[0],"match"),reconcileInvoice(invoices.targetIds[1],"review")
  ]);
  const report=await request("/reports/spendguard");
  console.log("Synthetic MarginOS shadow-mode demo created. These records are fictional and are not company data.");
  console.log(JSON.stringify({
    sourceSystem,
    imported:{vendorCount:vendor.targetIds.length,purchaseOrderCount:purchaseOrders.targetIds.length,
      goodsReceiptCount:receipts.targetIds.length,invoiceCount:invoices.targetIds.length},
    reconciliations:[
      {invoiceId:invoices.targetIds[0],case:"matched control",status:matched.status},
      {invoiceId:invoices.targetIds[1],case:"human review required",status:needsReview.status,
        exceptionCodes:needsReview.exceptions?.map(item=>item.code)??[]}
    ],
    report:{invoiceCount:report.summary.invoiceCount,matchedRunCount:report.summary.matchedRunCount,
      needsReviewRunCount:report.summary.needsReviewRunCount,openExceptionCount:report.summary.openExceptionCount,
      exposureByCurrency:report.exposureByCurrency},
    pages:{spendguard:"/spendguard",reports:"/reports",audit:"/audit"}
  },null,2));
}
main().catch(error=>{console.error("Demo seed failed:",error.message);process.exitCode=1;});
