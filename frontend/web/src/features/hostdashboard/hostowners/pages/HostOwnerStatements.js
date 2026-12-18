import React,{useCallback,useContext,useEffect,useMemo,useRef,useState} from "react";
import {LanguageContext} from "../../../../context/LanguageContext";
import {listOwners,listOwnerStatementDrafts,getOwnerStatementDraft,createOwnerStatementDraft} from "../services/ownerService";
import {dateInputToUtcMidnight} from "../utils/utcDate";
import HostOwnerStatementsSourcePreview from "./HostOwnerStatementsSourcePreview";
import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import de from "../../../../content/de.json";
import es from "../../../../content/es.json";
import {accessErrorText,canRetryLoad} from "../utils/ownerText";
import "../styles/HostOwnerStatementsExperience.scss";

const contentByLanguage={en,nl,de,es};
const DEFAULT_LANGUAGE="en";

const ownerLoadErrorText=(error,ownerMessages,fallback)=>{
  const accessMessage=accessErrorText(error,ownerMessages);
  if(accessMessage)return accessMessage;
  const serverMessage=typeof error?.serverMessage==="string"?error.serverMessage.trim():"";
  const errorMessage=typeof error?.message==="string"?error.message.trim():"";
  return serverMessage||errorMessage||fallback;
};

const ownerName=(owner)=>{
  if(!owner)return "";
  return [
    owner.company_name,
    [owner.first_name,owner.last_name].filter(Boolean).join(" ").trim(),
    owner.email,
    owner.id
  ].find((value)=>typeof value==="string"&&value.trim()!=="")||"";
};

const formatStatementMoney=(minorUnits,currency,fractionDigits=2)=>{
  if(minorUnits===null||minorUnits===undefined||!/^-?\d+$/.test(String(minorUnits)))return "—";
  const value=Number(minorUnits)/(10**fractionDigits);
  if(!Number.isFinite(value))return "—";
  try{return new Intl.NumberFormat(undefined,{style:"currency",currency,minimumFractionDigits:fractionDigits,maximumFractionDigits:fractionDigits}).format(value);}
  catch{return currency+" "+value.toFixed(fractionDigits);}
};

const formatStatementDate=(timestamp)=>Number.isFinite(timestamp)?new Intl.DateTimeFormat(undefined,{timeZone:"UTC"}).format(timestamp):"—";

const defaultPeriod=()=>{
  const now=new Date();
  const start=new Date(now.getFullYear(),now.getMonth(),1);
  const toInput=(date)=>date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0")+"-"+String(date.getDate()).padStart(2,"0");
  return {startDate:toInput(start),endDate:toInput(now)};
};

const ActionButton=({children,onClick,variant="secondary",disabled=false,title,type="button"})=>(
  <button type={type} className={"owner-statements-action owner-statements-action--"+variant} onClick={onClick} disabled={disabled} title={title}>
    {children}
  </button>
);

const MetricCard=({label,value,helper})=>(
  <div className="owner-statements-metric">
    <span>{label}</span>
    <strong>{value}</strong>
    {helper?<small>{helper}</small>:null}
  </div>
);

const Field=({label,children,helper})=>(
  <label className="owner-statements-field">
    <span className="owner-statements-field-label">{label}</span>
    {children}
    {helper?<small>{helper}</small>:null}
  </label>
);

const Steps=({step,c})=>{
  const labels=[c.stepOne,c.stepTwo,c.stepThree,c.stepFour];
  return <ol className="owner-statements-steps">
    {labels.map((label,index)=>{
      const number=index+1;
      const isActive=step===number;
      const isComplete=step>number;
      let className="";
      if(isActive)className="is-active";
      else if(isComplete)className="is-complete";
      return <li key={label} className={className}>
        <span className="owner-statements-step-number">{isComplete?"✓":number}</span>
        <span>{label}</span>
      </li>;
    })}
  </ol>;
};

const RuleRow=({label,value,c,status})=>(
  <div className="owner-statements-rule-row">
    <div><strong>{label}</strong><p>{value}</p></div>
    <span>{status||c.provisional}</span>
  </div>
);

const SavedStatementView = ({viewingSnapshot,owners,c,onBack})=>{
    const record=viewingSnapshot;
    const snapshot=record?.snapshot||{};
    const totals=snapshot.totals||{};
    const lines=Array.isArray(snapshot.lines)?snapshot.lines:[];
    const warnings=Array.isArray(snapshot?.warnings)?snapshot.warnings:[];
    return <div className="owner-statements-saved-detail">
      <div className="owner-statements-wizard-actions">
        <ActionButton onClick={onBack}>{c.backOverview}</ActionButton>
        <span>{c.status}: {record.status}</span>
      </div>
      <div className="owner-statements-wizard-heading">
        <h1>{c.savedStatement}</h1>
        <p>{ownerName(owners.find((owner)=>owner.id===record.ownerId))} · {formatStatementDate(record.period?.startMs)} – {formatStatementDate(record.period?.endMs-86400000)} · {record.currency}</p>
      </div>
      <section className="owner-statements-config-card">
        <div className="owner-statements-draft-lines">
          <div><span>{c.grossOwnerEarnings}</span><strong>{formatStatementMoney(totals.grossOwnerEarningsMinorUnits,record.currency,snapshot.fractionDigits)}</strong></div>
          <div><span>{c.confirmedRefunds}</span><strong>{formatStatementMoney(totals.confirmedRefundsMinorUnits,record.currency,snapshot.fractionDigits)}</strong></div>
          <div><span>{c.netEarnings}</span><strong>{formatStatementMoney(totals.preliminaryOwnerEarningsMinorUnits,record.currency,snapshot.fractionDigits)}</strong></div>
        </div>
        <p className="owner-statements-data-note">{c.preliminaryNote}</p>
        <h2>{c.statementLines}</h2>
        <div className="owner-statements-table-scroll">
          <table className="owner-statements-overview-table">
            <thead><tr><th>{c.statement}</th><th>{c.status}</th><th>{c.currency}</th></tr></thead>
            <tbody>{lines.map((line)=><tr key={line.lineId}>
              <td><strong>{line.description}</strong><small>{line.source?.type}: {line.source?.id}</small></td>
              <td>{line.kind}</td>
              <td>{formatStatementMoney(line.amountMinorUnits,record.currency,snapshot.fractionDigits)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <h2>{c.warnings}</h2>
        <ul>{warnings.map((warning,index)=><li key={warning.code||index}>{warning.message||warning.code}</li>)}</ul>
      </section>
    </div>;
  };



const OwnerStatementsOverview = ({c,snapshotOpenState,startCreation,snapshotsState,owners,openSavedSnapshot,loadMoreStatements}) => (
    <>
      {snapshotOpenState.status==="loading"?<p className="owner-statements-data-note" role="status">{c.loadingSavedStatement}</p>:null}
      {snapshotOpenState.status==="error"?<p className="owner-statements-form-error" role="alert">{snapshotOpenState.error?.message||c.statementOpenError}</p>:null}
      <div className="owner-statements-breadcrumb">{c.breadcrumb}</div>
      <div className="owner-statements-page-heading">
        <div>
          <div className="owner-statements-eyebrow">{c.subtitle}</div>
          <h1>{c.title}</h1>
          <p>{c.description}</p>
        </div>
        <span className="owner-statements-preview-badge">{c.sourceOnly}</span>
      </div>
      <div className="owner-statements-actions">
        <ActionButton variant="primary" onClick={startCreation}><span aria-hidden="true">＋</span>{c.create}</ActionButton>
        <ActionButton disabled title={c.unavailable}>{c.templates}</ActionButton>
        <ActionButton disabled title={c.unavailable}>{c.bulkExport}</ActionButton>
        <ActionButton disabled title={c.unavailable}>{c.bulkGenerate}</ActionButton>
        <ActionButton disabled title={c.unavailable}>{c.recurring}</ActionButton>
      </div>
      <section className="owner-statements-overview-section">
        <div className="owner-statements-section-heading"><h2>{c.overview}</h2><span>EUR · —</span></div>
        <div className="owner-statements-metrics">
          {[c.reservationRevenue,c.ownerEarnings,c.managerEarnings,c.otherFees,c.paidOwners,c.outstanding].map((label)=>(
            <MetricCard key={label} label={label} value="—"/>
          ))}
        </div>
        <p className="owner-statements-data-note">{c.noFinancialTotals}</p>
      </section>
      <section className="owner-statements-overview-section">
        <div className="owner-statements-section-heading"><h2>{c.allocation}</h2><span>—</span></div>
        <div className="owner-statements-allocation-empty">
          <div className="owner-statements-allocation-bar" aria-hidden="true"><span/><span/><span/></div>
          <div className="owner-statements-allocation-legend">
            <span><i className="owner-statements-dot owner-statements-dot--owner"/>{c.ownerShare}</span>
            <span><i className="owner-statements-dot owner-statements-dot--manager"/>{c.managerShare}</span>
            <span><i className="owner-statements-dot owner-statements-dot--fees"/>{c.feesShare}</span>
          </div>
          <p>{c.allocationNote}</p>
        </div>
      </section>
      <section className="owner-statements-overview-section owner-statements-table-section">
        <div className="owner-statements-section-heading"><h2>{c.statements}</h2><span>{snapshotsState.items.length}</span></div>
        <div className="owner-statements-filter-row">
          <input type="search" placeholder={c.search} disabled aria-label={c.search}/>
          <select disabled aria-label={c.period}><option>{c.period}</option></select>
          <select disabled aria-label={c.owner}><option>{c.owner}</option></select>
          <select disabled aria-label={c.status}><option>{c.status}</option></select>
          <select disabled aria-label={c.currency}><option>{c.currency}</option></select>
          <button type="button" disabled>{c.columns}</button>
        </div>
        <div className="owner-statements-table-scroll">
          <table className="owner-statements-overview-table">
            <thead><tr>
              <th>{c.statement}</th><th>{c.ownerProperties}</th><th>{c.period}</th>
              <th>{c.netEarnings}</th><th>{c.paid}</th><th>{c.outstanding}</th><th>{c.status}</th>
            </tr></thead>
            <tbody>{snapshotsState.status==="loading"?<tr><td colSpan="7"><div className="owner-statements-no-records"><strong>{c.loadingStatements}</strong></div></td></tr>:snapshotsState.status==="error"?<tr><td colSpan="7"><div className="owner-statements-no-records"><strong>{c.statementListError}</strong><p>{snapshotsState.error?.message||c.statementListError}</p></div></td></tr>:snapshotsState.items.length>0?snapshotsState.items.map((record)=>(
              <tr key={record.id}>
                <td><button type="button" className="owner-statements-link" onClick={()=>openSavedSnapshot(record)}>{record.id.slice(0,8)}</button></td>
                <td>{ownerName(owners.find((owner)=>owner.id===record.ownerId))||record.ownerId}<small>{record.propertyIds?.length||0} {c.propertiesLabel.toLowerCase()}</small></td>
                <td>{formatStatementDate(record.period?.startMs)} – {formatStatementDate(record.period?.endMs-86400000)}</td>
                <td>{formatStatementMoney(record.snapshot?.totals?.preliminaryOwnerEarningsMinorUnits,record.currency,record.snapshot?.fractionDigits)}</td>
                <td>—</td><td>—</td><td>{record.status}</td>
              </tr>
            )):<tr><td colSpan="7"><div className="owner-statements-no-records"><strong>{c.noStatements}</strong><p>{c.noStatementsNote}</p></div></td></tr>}</tbody>
          </table>
        </div>
        <div className="owner-statements-table-footer"><span>{snapshotsState.items.length} {c.statements.toLowerCase()}</span><span>{c.unavailable}</span></div>
        {snapshotsState.hasMore?<div className="owner-statements-wizard-actions"><ActionButton onClick={loadMoreStatements} disabled={snapshotsState.loadingMore}>{snapshotsState.loadingMore?c.loadingMoreStatements:c.loadMoreStatements}</ActionButton>{snapshotsState.loadMoreError?<span className="owner-statements-form-error" role="alert">{snapshotsState.loadMoreError.message||c.loadMoreStatementsError}</span>:null}</div>:null}
      </section>
    </>
  );



const OwnerStatementsStepOne = ({c,selectedOwnerId,setSelectedOwnerId,ownersState,owners,period,setPeriod,formError,onCriteriaChange,setStep,continueToRules}) => (
    <>
      <div className="owner-statements-breadcrumb">{c.breadcrumb}</div>
      <div className="owner-statements-wizard-heading"><h1>{c.createTitle}</h1><p>{c.stepOf} 1 {c.of} 4 · {c.stepOneHelp}</p></div>
      <Steps step={1} c={c}/>
      <section className="owner-statements-config-card">
        <Field label={c.ownerLabel}>
          <select value={selectedOwnerId} onChange={(event)=>{setSelectedOwnerId(event.target.value);onCriteriaChange();}} disabled={ownersState.status!=="ready"||owners.length===0}>
            {owners.map((owner)=><option key={owner.id} value={owner.id}>{ownerName(owner)}</option>)}
          </select>
        </Field>
        <Field label={c.propertiesLabel} helper={c.propertyNote}>
          <div className="owner-statements-property-scope">
            <strong>{c.allProperties}</strong>
          </div>
        </Field>
        <div className="owner-statements-two-fields">
          <Field label={c.startDate}><input type="date" value={period.startDate} onChange={(event)=>{setPeriod((current)=>({...current,startDate:event.target.value}));onCriteriaChange();}}/></Field>
          <Field label={c.endDate}><input type="date" value={period.endDate} onChange={(event)=>{setPeriod((current)=>({...current,endDate:event.target.value}));onCriteriaChange();}}/></Field>
        </div>
        <div className="owner-statements-two-fields">
          <Field label={c.currencyLabel} helper={c.currencyNote}><input type="text" value={c.detectedBySource} readOnly/></Field>
          <Field label={c.companyLabel}><input type="text" value={c.brandNotConfigured} readOnly/></Field>
        </div>
        {formError?<p className="owner-statements-form-error" role="alert">{formError}</p>:null}
      </section>
      <div className="owner-statements-wizard-actions">
        <ActionButton onClick={()=>setStep(0)}>{c.back}</ActionButton>
        <ActionButton variant="primary" onClick={continueToRules} disabled={ownersState.status!=="ready"||owners.length===0}>{c.continueRules}</ActionButton>
      </div>
    </>
  );



const OwnerStatementsStepTwo = ({c,selectedOwner,periodLabel,policyRows,setStep}) => (
    <>
      <div className="owner-statements-breadcrumb">{c.breadcrumb}</div>
      <div className="owner-statements-wizard-heading"><h1>{c.financialRules}</h1><p>{c.stepOf} 2 {c.of} 4 · {c.stepTwoHelp}</p></div>
      <Steps step={2} c={c}/>
      <section className="owner-statements-config-card">
        <div className="owner-statements-selected-context">
          <div><span>{c.ownerLabel}</span><strong>{ownerName(selectedOwner)}</strong></div>
          <div><span>{c.periodLabel}</span><strong>{periodLabel}</strong></div>
        </div>
        <div className="owner-statements-policy-warning">
          <strong>{c.waitingApproval}</strong>
          <p>{c.waitingNote}</p>
        </div>
        <div className="owner-statements-rule-list">
          <RuleRow label={c.agreement} value={c.agreementValue} c={c} status={c.notAvailable}/>
          {policyRows.map(([label,value,status])=><RuleRow key={label} label={label} value={value} c={c} status={status}/>)}
        </div>
      </section>
      <div className="owner-statements-wizard-actions">
        <ActionButton onClick={()=>setStep(1)}>{c.back}</ActionButton>
        <ActionButton variant="primary" onClick={()=>setStep(3)}>{c.previewSource}</ActionButton>
      </div>
    </>
  );



const OwnerStatementsStepThree = ({c,ownersState,owners,selectedOwnerId,period,setStep}) => (
    <>
      <div className="owner-statements-breadcrumb">{c.breadcrumb}</div>
      <div className="owner-statements-wizard-heading"><h1>{c.sourcePreview}</h1><p>{c.stepOf} 3 {c.of} 4 · {c.sourceHelp}</p></div>
      <Steps step={3} c={c}/>
      <div className="owner-statements-source-note"><strong>{c.sourcePreview}</strong><p>{c.sourceHelp}</p></div>
      {ownersState.status==="ready"?(
        <HostOwnerStatementsSourcePreview
          key={selectedOwnerId+"-"+period.startDate+"-"+period.endDate}
          embedded
          initialOwners={owners}
          initialOwnerId={selectedOwnerId}
          initialPeriod={period}
        />
      ):<div className="owner-statements-config-card"><p>{c.loadError}</p></div>}
      <div className="owner-statements-wizard-actions">
        <ActionButton onClick={()=>setStep(2)}>{c.back}</ActionButton>
        <ActionButton variant="primary" onClick={()=>setStep(4)}>{c.checkReadiness}</ActionButton>
      </div>
    </>
  );



const OwnerStatementsStepFour = ({c,generationState,snapshotOpenState,setStep,openSavedSnapshot,generateDraft}) => (
    <>
      <div className="owner-statements-breadcrumb">{c.breadcrumb}</div>
      <div className="owner-statements-wizard-heading"><h1>{c.draftReadiness}</h1><p>{c.stepOf} 4 {c.of} 4 · {c.preliminaryNote}</p></div>
      <Steps step={4} c={c}/>
      <section className="owner-statements-config-card">
        <div className="owner-statements-policy-warning">
          <strong>{c.preliminaryStatement}</strong>
          <p>{c.preliminaryNote}</p>
        </div>
        <div className="owner-statements-draft-lines">
          {[
            [c.grossOwnerEarnings,c.calculatedFromInvoices],
            [c.confirmedRefunds,c.confirmedOnly],
            [c.managerCommission,c.notAvailable],
            [c.expensesAndFees,c.notAvailable],
            [c.taxTreatment,c.notAvailable],
            [c.ownerPayments,c.notAvailable]
          ].map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}
        </div>
        {generationState.status==="error"?<p className="owner-statements-form-error" role="alert">{generationState.error?.message||c.draftGenerationError}</p>:null}
        {snapshotOpenState.status==="loading"?<p className="owner-statements-data-note" role="status">{c.loadingSavedStatement}</p>:null}
        {snapshotOpenState.status==="error"?<p className="owner-statements-form-error" role="alert">{snapshotOpenState.error?.message||c.statementOpenError}</p>:null}
        {generationState.status==="ready"?<div className="owner-statements-policy-warning">
          <strong>{c.draftGenerated}</strong>
          <p>{generationState.snapshots.length} {c.statementDraftsSaved}</p>
          {generationState.snapshots.map((record)=><p key={record.id}>
            <button type="button" className="owner-statements-link" onClick={()=>openSavedSnapshot(record)}>{c.openStatement} · {record.currency} · {record.id.slice(0,8)}</button>
          </p>)}
        </div>:null}
      </section>
      <div className="owner-statements-wizard-actions">
        <ActionButton onClick={()=>setStep(3)}>{c.returnPreview}</ActionButton>
        <ActionButton variant="primary" onClick={generateDraft} disabled={generationState.status==="loading"||generationState.status==="ready"}>
          {generationState.status==="loading"?c.generating:c.generateDraft}
        </ActionButton>
      </div>
    </>
  );



const renderOwnerStatementsView = (props) => {
  if (props.viewingSnapshot) {
    return <SavedStatementView
      viewingSnapshot={props.viewingSnapshot}
      owners={props.owners}
      c={props.c}
      onBack={props.onBack}
    />;
  }

  switch (props.step) {
    case 1:
      return <OwnerStatementsStepOne {...props} />;
    case 2:
      return <OwnerStatementsStepTwo {...props} />;
    case 3:
      return <OwnerStatementsStepThree {...props} />;
    case 4:
      return <OwnerStatementsStepFour {...props} />;
    default:
      return <OwnerStatementsOverview {...props} />;
  }
};

const OwnerStatements=()=>{
  const {language}=useContext(LanguageContext);
  const activeLanguage=contentByLanguage[language]?.hostOwnerStatementsExperience?language:DEFAULT_LANGUAGE;
  const c=contentByLanguage[activeLanguage].hostOwnerStatementsExperience;
  const [ownersState,setOwnersState]=useState({status:"loading"});
  const [selectedOwnerId,setSelectedOwnerId]=useState("");
  const [period,setPeriod]=useState(defaultPeriod);
  const [step,setStep]=useState(0);
  const [formError,setFormError]=useState("");
  const [snapshotsState,setSnapshotsState]=useState({status:"loading",items:[],hasMore:false,nextOffset:0,loadingMore:false,loadMoreError:null});
  const [generationState,setGenerationState]=useState({status:"idle",snapshots:[]});
  const [viewingSnapshot,setViewingSnapshot]=useState(null);
  const [snapshotOpenState,setSnapshotOpenState]=useState({status:"idle"});
  const [idempotencyKey,setIdempotencyKey]=useState("");
  const draftRequestId=useRef(0);
  const snapshotListRequestId=useRef(0);
  const snapshotOpenRequestId=useRef(0);
  const loadOwners=useCallback(async()=>{
    setOwnersState({status:"loading"});
    try{
      const response=await listOwners();
      if(!Array.isArray(response))throw new Error("Invalid owners response.");
      const owners=response.filter((owner)=>typeof owner?.id==="string"&&owner.id.trim()!=="");
      setOwnersState({status:"ready",owners});
      setSelectedOwnerId((current)=>owners.some((owner)=>owner.id===current)?current:owners.find((owner)=>owner.status!=="archived")?.id||owners[0]?.id||"");
    }catch(error){
      setOwnersState({status:"error",error});
    }
  },[]);
  useEffect(()=>{void loadOwners();},[loadOwners]);

  const loadSnapshots=useCallback(async()=>{
    const requestId=++snapshotListRequestId.current;
    setSnapshotsState((current)=>({
      ...current,
      status:current.items.length>0?"ready":"loading",
      loadingMore:false,
      error:null,
      loadMoreError:null
    }));
    try{
      const response=await listOwnerStatementDrafts({limit:100,offset:0});
      if(requestId!==snapshotListRequestId.current)return;
      if(!Array.isArray(response))throw new Error("The owner statements endpoint returned an unexpected response.");
      const items=response.filter((record)=>typeof record?.id==="string"&&record.id.trim()!=="");
      setSnapshotsState({
        status:"ready",
        items,
        hasMore:response.length===100,
        nextOffset:response.length,
        loadingMore:false,
        error:null,
        loadMoreError:null
      });
    }catch(error){
      if(requestId===snapshotListRequestId.current){
        setSnapshotsState((current)=>({...current,status:"error",loadingMore:false,error}));
      }
    }
  },[]);
  useEffect(()=>{void loadSnapshots();},[loadSnapshots]);

  const loadMoreStatements=async()=>{
    if(snapshotsState.status!=="ready"||!snapshotsState.hasMore||snapshotsState.loadingMore)return;
    const requestId=++snapshotListRequestId.current;
    const offset=snapshotsState.nextOffset;
    setSnapshotsState((current)=>({...current,loadingMore:true,loadMoreError:null}));
    try{
      const response=await listOwnerStatementDrafts({limit:100,offset});
      if(requestId!==snapshotListRequestId.current)return;
      if(!Array.isArray(response))throw new Error("The owner statements endpoint returned an unexpected response.");
      const items=response.filter((record)=>typeof record?.id==="string"&&record.id.trim()!=="");
      setSnapshotsState((current)=>{
        if(requestId!==snapshotListRequestId.current)return current;
        const byId=new Map([...current.items,...items].map((record)=>[record.id,record]));
        return {
          ...current,
          status:"ready",
          items:[...byId.values()],
          hasMore:response.length===100,
          nextOffset:offset+response.length,
          loadingMore:false,
          loadMoreError:null
        };
      });
    }catch(error){
      if(requestId===snapshotListRequestId.current){
        setSnapshotsState((current)=>({...current,loadingMore:false,loadMoreError:error}));
      }
    }
  };

  const owners=ownersState.status==="ready"?ownersState.owners:[];
  const selectedOwner=owners.find((owner)=>owner.id===selectedOwnerId)||null;
  const periodLabel=useMemo(()=>period.startDate+" — "+period.endDate,[period]);
  const policyRows=[
    [c.attribution,c.attributionValue,c.provisional],
    [c.eligibility,c.eligibilityValue,c.provisional],
    [c.commission,c.commissionValue,c.excluded],
    [c.fees,c.feesValue,c.excluded],
    [c.taxes,c.taxesValue,c.unclassified],
    [c.ownership,c.ownershipValue,c.provisional],
    [c.currencyRounding,c.currencyRoundingValue,c.provisional]
  ];

  const createIdempotencyKey=()=>globalThis.crypto?.randomUUID?.()||("owner-statement-"+Date.now());
  const handleCriteriaChange=()=>{
    ++draftRequestId.current;
    ++snapshotOpenRequestId.current;
    setGenerationState({status:"idle",snapshots:[]});
    setSnapshotOpenState({status:"idle"});
    setIdempotencyKey(createIdempotencyKey());
    setFormError("");
  };
  const startCreation=()=>{
    ++draftRequestId.current;
    ++snapshotOpenRequestId.current;
    setViewingSnapshot(null);
    setSnapshotOpenState({status:"idle"});
    setGenerationState({status:"idle",snapshots:[]});
    setIdempotencyKey(createIdempotencyKey());
    setFormError("");
    setPeriod(defaultPeriod());
    setStep(1);
  };
  const continueToRules=()=>{
    const start=dateInputToUtcMidnight(period.startDate);
    const end=dateInputToUtcMidnight(period.endDate);
    if(!selectedOwnerId){setFormError(c.selectOwner);return;}
    if(start===null||end===null||end<start){setFormError(c.invalidDates);return;}
    setFormError("");
    setStep(2);
  };


  const generateDraft=async()=>{
    const start=dateInputToUtcMidnight(period.startDate);
    const end=dateInputToUtcMidnight(period.endDate);
    if(!selectedOwnerId){setFormError(c.selectOwner);return;}
    if(start===null||end===null||end<start){setFormError(c.invalidDates);return;}
    if(generationState.status==="loading"||generationState.status==="ready")return;

    const requestId=++draftRequestId.current;
    const requestOwnerId=selectedOwnerId;
    const requestPeriodStartMs=start;
    const requestPeriodEndMs=end+86400000;
    const requestKey=idempotencyKey||("owner-statement-"+Date.now()+"-"+requestOwnerId);
    if(!idempotencyKey)setIdempotencyKey(requestKey);
    setGenerationState({status:"loading",snapshots:[]});
    try{
      const response=await createOwnerStatementDraft({
        ownerId:requestOwnerId,
        periodStartMs:requestPeriodStartMs,
        periodEndMs:requestPeriodEndMs,
        idempotencyKey:requestKey
      });
      if(requestId!==draftRequestId.current)return;
      const savedSnapshots=Array.isArray(response?.snapshots)
        ?response.snapshots.filter((record)=>typeof record?.id==="string"&&record.id.trim()!=="")
        :[];
      if(savedSnapshots.length===0){
        throw new Error("The statement service did not return a saved draft.");
      }
      setGenerationState({status:"ready",snapshots:savedSnapshots});
      await loadSnapshots();
    }catch(error){
      if(requestId===draftRequestId.current)setGenerationState({status:"error",snapshots:[],error});
    }
  };

  const openSavedSnapshot=async(record)=>{
    if(typeof record?.id!=="string"||record.id.trim()==="")return;
    const requestId=++snapshotOpenRequestId.current;
    setViewingSnapshot(null);
    setSnapshotOpenState({status:"loading",id:record.id});
    try{
      const response=await getOwnerStatementDraft(record.id);
      if(requestId!==snapshotOpenRequestId.current)return;
      if(!Array.isArray(response?.snapshot?.lines)){
        throw new Error("The statement endpoint returned an incomplete snapshot.");
      }
      setViewingSnapshot(response);
      setSnapshotOpenState({status:"idle"});
      setStep(0);
    }catch(error){
      if(requestId===snapshotOpenRequestId.current)setSnapshotOpenState({status:"error",id:record.id,error});
    }
  };

  return <div className="page-body host-owner-statements host-owner-statements-experience">
    {ownersState.status==="loading"?<div className="owner-statements-loading" role="status">{c.loadingOwners}</div>:null}
    {ownersState.status==="error"?<div className="owner-statements-error" role="alert"><p>{ownerLoadErrorText(ownersState.error,contentByLanguage[activeLanguage].hostOwners,c.loadError)}</p>{canRetryLoad(ownersState.error)?<ActionButton onClick={loadOwners}>{c.retry}</ActionButton>:null}</div>:null}
    {ownersState.status==="ready"&&owners.length===0?<div className="owner-statements-no-records"><strong>{c.noStatements}</strong><p>{c.noProperties}</p></div>:null}
    {ownersState.status==="ready"&&owners.length>0?(
      renderOwnerStatementsView({
        viewingSnapshot,
        owners,
        c,
        step,
        onBack:()=>{++snapshotOpenRequestId.current;setSnapshotOpenState({status:"idle"});setViewingSnapshot(null);},
        snapshotOpenState,
        startCreation,
        snapshotsState,
        loadMoreStatements,
        openSavedSnapshot,
        selectedOwnerId,
        setSelectedOwnerId,
        ownersState,
        period,
        setPeriod,
        formError,
        onCriteriaChange:handleCriteriaChange,
        setStep,
        continueToRules,
        selectedOwner,
        periodLabel,
        policyRows,
        generationState,
        generateDraft
      })
    ):null}
  </div>;
};

export default OwnerStatements;
