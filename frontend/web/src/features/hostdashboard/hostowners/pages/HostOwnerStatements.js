import React,{useCallback,useContext,useEffect,useRef,useState} from "react";
import PulseBarsLoader from "../../../../components/loaders/PulseBarsLoader";
import {LanguageContext} from "../../../../context/LanguageContext";
import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import de from "../../../../content/de.json";
import es from "../../../../content/es.json";
import {getFinancialSourceData,listOwners} from "../services/ownerService";
import {DAY_MS,dateInputToUtcMidnight} from "../utils/utcDate";
import "../styles/HostOwnerStatements.scss";

const contentByLanguage={en,nl,de,es};
const DEFAULT_LANGUAGE="en";
const PAGE_SIZE=100;
const TITLE_ID="host-owner-statements-title";

const dateInputValue=(date)=>date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0")+"-"+String(date.getDate()).padStart(2,"0");
const defaultPeriod=()=>{const today=new Date();return {startDate:today.getFullYear()+"-"+String(today.getMonth()+1).padStart(2,"0")+"-01",endDate:dateInputValue(today)};};
const ownerDisplayName=(owner)=>[owner.company_name,[owner.first_name,owner.last_name].filter(Boolean).join(" ").trim(),owner.email,owner.id].find((value)=>typeof value==="string"&&value.trim()!=="");
const formatDate=(value,language,fallback)=>{
  if(value===null||value===undefined||value==="")return fallback;
  const timestamp=typeof value==="number"?value:Number(value);
  return Number.isFinite(timestamp)?new Intl.DateTimeFormat(language,{dateStyle:"medium",timeZone:"UTC"}).format(new Date(timestamp)):fallback;
};
const formatSourceAmount=(amount,currency,fallback)=>amount===null||amount===undefined||amount===""?fallback:[String(amount),currency].filter(Boolean).join(" ");
const errorText=(error,t)=>error?.status===401?t.errorSignedOut:error?.status===403?t.errorForbidden:t.previewLoadError;
const appendPreviewData=(current,next)=>{
  const oldReady=current.dataQuality?.sourceReadiness||{};
  const newReady=next.dataQuality?.sourceReadiness||{};
  const bookings=[...(oldReady.bookings||[]),...(newReady.bookings||[])];
  const invoices=[...(oldReady.invoices||[]),...(newReady.invoices||[])];
  const invoiceMap=new Map([...current.invoiceSnapshots,...(next.invoiceSnapshots||[])].map((item)=>[item.invoiceId,item]));
  return {
    ...current,
    bookingCandidates:[...current.bookingCandidates,...next.bookingCandidates],
    invoiceSnapshots:[...invoiceMap.values()],
    dataQuality:{
      ...current.dataQuality,
      missingCurrencyBookingIds:[...new Set([...(current.dataQuality?.missingCurrencyBookingIds||[]),...(next.dataQuality?.missingCurrencyBookingIds||[])])],
      missingChannexCurrencyBookingIds:[...new Set([...(current.dataQuality?.missingChannexCurrencyBookingIds||[]),...(next.dataQuality?.missingChannexCurrencyBookingIds||[])])],
      missingMinorUnitAmountBookingIds:[...new Set([...(current.dataQuality?.missingMinorUnitAmountBookingIds||[]),...(next.dataQuality?.missingMinorUnitAmountBookingIds||[])])],
      sourceReadiness:{
        ...oldReady,
        ...newReady,
        bookings,
        invoices,
        summary:{
          bookingCount:bookings.length,
          bookingsWithCompleteAmountAndCurrency:bookings.filter((item)=>item.amountAndCurrencyStatus==="complete").length,
          bookingsWithBlockers:bookings.filter((item)=>item.blockers?.length>0).length,
          bookingsRequiringRefundReview:bookings.filter((item)=>item.refundReviewRequired).length,
          invoiceCount:invoices.length,
          invoicesWithMissingSnapshotFields:invoices.filter((item)=>item.missingFields?.length>0).length,
        },
      },
    },
    pagination:next.pagination,
  };
};

const HostOwnerStatements=()=>{
  const {language}=useContext(LanguageContext);
  const activeLanguage=contentByLanguage[language]?.hostOwnerStatements?language:DEFAULT_LANGUAGE;
  const t=contentByLanguage[activeLanguage].hostOwnerStatements;
  const [ownersState,setOwnersState]=useState({status:"loading"});
  const [selectedOwnerId,setSelectedOwnerId]=useState("");
  const [period,setPeriod]=useState(defaultPeriod);
  const [previewState,setPreviewState]=useState({status:"idle"});
  const [loadingMore,setLoadingMore]=useState(false);
  const [loadMoreError,setLoadMoreError]=useState("");
  const previewRequestId=useRef(0);
  const loadMoreRequestId=useRef(0);

  const loadOwners=useCallback(async()=>{
    setOwnersState({status:"loading"});
    try{
      const result=await listOwners();
      if(!Array.isArray(result))throw new Error("Invalid owners response.");
      const owners=result.filter((owner)=>typeof owner?.id==="string"&&owner.id.trim()!=="");
      setOwnersState({status:"ready",owners});
      setSelectedOwnerId((current)=>owners.some((owner)=>owner.id===current)?current:owners.find((owner)=>owner.status!=="archived")?.id||owners[0]?.id||"");
    }catch(error){setOwnersState({status:"error",error});}
  },[]);

  useEffect(()=>{void loadOwners();},[loadOwners]);

  const clearPreviewForCriteriaChange = () => {
    ++previewRequestId.current;
    ++loadMoreRequestId.current;
    setPreviewState({status:"idle"});
    setLoadingMore(false);
    setLoadMoreError("");
  };

  const handlePreview=async(event)=>{
    event.preventDefault();
    const requestId=++previewRequestId.current;
    ++loadMoreRequestId.current;
    setLoadingMore(false);
    setLoadMoreError("");
    const start=dateInputToUtcMidnight(period.startDate);
    const inclusiveEnd=dateInputToUtcMidnight(period.endDate);
    if(start===null||inclusiveEnd===null||inclusiveEnd<start){setPreviewState({status:"error",message:t.invalidDates});return;}
    if(!selectedOwnerId){setPreviewState({status:"error",message:t.selectOwner});return;}
    const request={ownerId:selectedOwnerId,periodStartMs:start,periodEndMs:inclusiveEnd+DAY_MS};
    setPreviewState({status:"loading"});
    try{
      const data=await getFinancialSourceData({...request,limit:PAGE_SIZE,offset:0});
      if(requestId!==previewRequestId.current)return;
      if(!data||!Array.isArray(data.bookingCandidates)||!Array.isArray(data.ownershipAssignments))throw new Error("Invalid financial source data response.");
      setPreviewState({status:"ready",data,request,requestId});
    }catch(error){
      if(requestId===previewRequestId.current)setPreviewState({status:"error",message:errorText(error,t)});
    }
  };

  const handleLoadMore=async()=>{
    if(previewState.status!=="ready"||!Number.isSafeInteger(previewState.data.pagination?.nextOffset)||loadingMore)return;
    const activePreviewId=previewState.requestId;
    const requestId=++loadMoreRequestId.current;
    setLoadingMore(true);
    setLoadMoreError("");
    try{
      const next=await getFinancialSourceData({...previewState.request,limit:PAGE_SIZE,offset:previewState.data.pagination.nextOffset});
      if(activePreviewId!==previewRequestId.current||requestId!==loadMoreRequestId.current)return;
      setPreviewState((current)=>current.status==="ready"&&current.requestId===activePreviewId&&activePreviewId===previewRequestId.current&&requestId===loadMoreRequestId.current?{...current,data:appendPreviewData(current.data,next)}:current);
    }catch(error){
      if(activePreviewId===previewRequestId.current&&requestId===loadMoreRequestId.current)setLoadMoreError(errorText(error,t));
    }finally{
      if(activePreviewId===previewRequestId.current&&requestId===loadMoreRequestId.current)setLoadingMore(false);
    }
  };

  const ownerError=ownersState.status==="error"?errorText(ownersState.error,t):"";
  const data=previewState.status==="ready"?previewState.data:null;
  const readiness=data?.dataQuality?.sourceReadiness;
  const readinessByBookingId=new Map((readiness?.bookings||[]).map((item)=>[item.bookingId,item]));
  const summary=readiness?.summary||{};
  const bookingsToReview=(readiness?.bookings||[]).filter((item)=>item.blockers?.length>0||item.refundReviewRequired).length;
  const blockerText=(blocker)=>blocker==="missing_or_invalid_currency"?t.missingCurrency:blocker==="missing_minor_unit_amount"?t.missingMinorUnitAmount:blocker==="invalid_minor_unit_amount"?t.invalidMinorUnitAmount:t.sourceNeedsReview;

  return <div className="page-body host-owner-statements">
    <header className="host-owner-statements-header">
      <h2 id={TITLE_ID}>{t.title}</h2>
      <p>{t.description}</p>
    </header>

    {ownersState.status==="loading"?<PulseBarsLoader message={t.loadingOwners}/>:null}
    {ownersState.status==="error"?<div className="host-owner-statements-message" role="alert">
      <p>{ownerError}</p>
      {ownersState.error?.status!==401&&ownersState.error?.status!==403?<button type="button" className="host-owner-statements-button" onClick={loadOwners}>{t.retry}</button>:null}
    </div>:null}
    {ownersState.status==="ready"&&ownersState.owners.length===0?<section className="host-owner-statements-empty"><h3>{t.noOwnersTitle}</h3><p>{t.noOwnersDescription}</p></section>:null}

    {ownersState.status==="ready"&&ownersState.owners.length>0?<>
      <form className="host-owner-statements-form" onSubmit={handlePreview}>
        <label><span>{t.ownerLabel}</span>
          <select value={selectedOwnerId} onChange={(event)=>{setSelectedOwnerId(event.target.value);clearPreviewForCriteriaChange();}} required>
            {ownersState.owners.map((owner)=><option key={owner.id} value={owner.id}>{ownerDisplayName(owner)}</option>)}
          </select>
        </label>
        <label><span>{t.startDateLabel}</span><input type="date" value={period.startDate} onChange={(event)=>{setPeriod((current)=>({...current,startDate:event.target.value}));clearPreviewForCriteriaChange();}} required/></label>
        <label><span>{t.endDateLabel}</span><input type="date" value={period.endDate} onChange={(event)=>{setPeriod((current)=>({...current,endDate:event.target.value}));clearPreviewForCriteriaChange();}} required/></label>
        <button type="submit" className="host-owner-statements-button" disabled={previewState.status==="loading"}>{previewState.status==="loading"?t.loadingPreview:t.previewButton}</button>
      </form>

      {previewState.status==="error"?<div className="host-owner-statements-message" role="alert"><p>{previewState.message}</p></div>:null}
      {previewState.status==="loading"?<PulseBarsLoader message={t.loadingPreview}/>:null}
      {previewState.status==="idle"?<section className="host-owner-statements-empty"><h3>{t.previewPromptTitle}</h3><p>{t.previewPromptDescription}</p></section>:null}

      {data?<>
        <section className="host-owner-statements-preview-note"><h3>{t.sourcePreviewTitle}</h3><p>{t.sourcePreviewNote}</p></section>
        <section className="host-owner-statements-summary" aria-label={t.summaryTitle}>
          <div>
            <span>{t.bookingCandidates}</span>
            <strong>{data.bookingCandidates.length}</strong>
            {data.pagination?.hasMore?<small>{t.moreBookingCandidatesAvailable}</small>:null}
          </div>
          <div><span>{t.completeSourceData}</span><strong>{summary.bookingsWithCompleteAmountAndCurrency||0}</strong></div>
          <div><span>{t.bookingsToReview}</span><strong>{bookingsToReview}</strong></div>
        </section>

        <section className="host-owner-statements-section">
          <h3>{t.ownershipTitle}</h3>
          {data.ownershipAssignments.length===0?<p>{t.noOwnershipAssignments}</p>:<div className="host-owner-statements-table-wrap">
            <table className="host-owner-statements-table">
              <thead><tr><th scope="col">{t.propertyIdLabel}</th><th scope="col">{t.ownerShareLabel}</th><th scope="col">{t.effectiveFromLabel}</th><th scope="col">{t.effectiveToLabel}</th></tr></thead>
              <tbody>{data.ownershipAssignments.map((item)=><tr key={item.propertyId+"-"+item.effectiveFromMs}>
                <td>{item.propertyId}</td>
                <td>{(item.ownershipBasisPoints/100).toLocaleString(activeLanguage,{maximumFractionDigits:2})}%</td>
                <td>{formatDate(item.effectiveFromMs,activeLanguage,t.notProvided)}</td>
                <td>{item.effectiveToMs===null?t.current:formatDate(item.effectiveToMs,activeLanguage,t.notProvided)}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        </section>

        <section className="host-owner-statements-section">
          <h3>{t.bookingCandidatesTitle}</h3>
          {data.bookingCandidates.length===0?<p>{t.noBookingCandidates}</p>:<div className="host-owner-statements-table-wrap">
            <table className="host-owner-statements-table">
              <thead><tr><th scope="col">{t.bookingIdLabel}</th><th scope="col">{t.bookingStatusLabel}</th><th scope="col">{t.bookingTypeLabel}</th><th scope="col">{t.stayDatesLabel}</th><th scope="col">{t.sourceAmountLabel}</th><th scope="col">{t.sourceReadinessLabel}</th></tr></thead>
              <tbody>{data.bookingCandidates.map((booking)=>{
                const check=readinessByBookingId.get(booking.bookingId);
                const blockers=check?.blockers||[];
                return <tr key={booking.bookingId}>
                  <td>{booking.bookingId}</td>
                  <td>{booking.status||t.notProvided}</td>
                  <td>{booking.bookingType||booking.bookingSource||t.notProvided}</td>
                  <td>{formatDate(booking.arrivalDateMs,activeLanguage,t.notProvided)}{" – "}{formatDate(booking.departureDateMs,activeLanguage,t.notProvided)}</td>
                  <td>
                    <span>{formatSourceAmount(booking.rawTotalPrice,booking.currency,t.notProvided)}</span>
                    {booking.rawTotalPriceMinor!==null&&booking.rawTotalPriceMinor!==undefined?<small>{String(booking.rawTotalPriceMinor)+" "+(booking.currency||"")+" ("+t.minorUnits+")"}</small>:<small>{t.exactAmountMissing}</small>}
                  </td>
                  <td>
                    {!check?<span className="host-owner-statements-status host-owner-statements-status--warning">{t.readinessUnavailable}</span>:blockers.length===0?<span className="host-owner-statements-status">{t.amountCurrencyPresent}</span>:<ul className="host-owner-statements-warnings">{blockers.map((blocker)=><li key={blocker}>{blockerText(blocker)}</li>)}</ul>}
                    {check?.refundReviewRequired?<span className="host-owner-statements-status host-owner-statements-status--warning">{t.refundReview}</span>:null}
                  </td>
                </tr>;
              })}</tbody>
            </table>
          </div>}
          {data.pagination?.hasMore?<div className="host-owner-statements-more">
            {loadMoreError?<p role="alert">{loadMoreError}</p>:null}
            <button type="button" className="host-owner-statements-button-secondary" onClick={handleLoadMore} disabled={loadingMore}>{loadingMore?t.loadingMore:t.loadMore}</button>
          </div>:null}
        </section>

        <section className="host-owner-statements-section">
          <h3>{t.invoiceSnapshotsTitle}</h3><p className="host-owner-statements-section-note">{t.invoicesSupplementalNote}</p>
          {data.invoiceSnapshots?.length===0?<p>{t.noInvoiceSnapshots}</p>:<div className="host-owner-statements-table-wrap">
            <table className="host-owner-statements-table">
              <thead><tr><th scope="col">{t.invoiceNumberLabel}</th><th scope="col">{t.bookingIdLabel}</th><th scope="col">{t.invoiceStatusLabel}</th><th scope="col">{t.sourceAmountLabel}</th></tr></thead>
              <tbody>{data.invoiceSnapshots.map((invoice)=><tr key={invoice.invoiceId}>
                <td>{invoice.invoiceNumber||invoice.invoiceId}</td><td>{invoice.bookingId||t.notProvided}</td><td>{invoice.status||t.notProvided}</td>
                <td><span>{formatSourceAmount(invoice.grossAmount,invoice.currency,t.notProvided)}</span>
                  {invoice.grossAmountMinor!==null&&invoice.grossAmountMinor!==undefined?<small>{String(invoice.grossAmountMinor)+" "+(invoice.currency||"")+" ("+t.minorUnits+")"}</small>:<small>{t.exactAmountMissing}</small>}
                </td>
              </tr>)}</tbody>
            </table>
          </div>}
        </section>
      </>:null}
    </>:null}
  </div>;
};

export default HostOwnerStatements;
