import React,{useCallback,useContext,useEffect,useRef,useState} from "react";
import PulseBarsLoader from "../../../../components/loaders/PulseBarsLoader";
import {LanguageContext} from "../../../../context/LanguageContext";
import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import de from "../../../../content/de.json";
import es from "../../../../content/es.json";
import {getFinancialSourceData,listOwners} from "../services/ownerService";
import {DAY_MS,dateInputToUtcMidnight} from "../utils/utcDate";
import {downloadOwnerStatementSourceCsv} from "../utils/ownerStatementSourceCsv";
import {BookingCandidatesTable,InvoiceSnapshotsTable,OwnerStatementsFilterForm,OwnerStatementsHeader,OwnerStatementsPreviewSummary,OwnershipAssignmentsTable,SourceLimitations,bookingNeedsReview} from "./HostOwnerStatementsComponents";
import "../styles/HostOwnerStatements.scss";

const contentByLanguage={en,nl,de,es};
const DEFAULT_LANGUAGE="en";
const PAGE_SIZE=100;

const dateInputValue=(date)=>date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0")+"-"+String(date.getDate()).padStart(2,"0");
const defaultPeriod=()=>{const today=new Date();return {startDate:today.getFullYear()+"-"+String(today.getMonth()+1).padStart(2,"0")+"-01",endDate:dateInputValue(today)};};
const errorText=(error,t)=>error?.status===401?t.errorSignedOut:error?.status===403?t.errorForbidden:t.previewLoadError;
const isRecord=(value)=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const isNonNegativeSafeInteger=(value)=>Number.isSafeInteger(value)&&value>=0;
const limitationCodesOf=(dataQuality)=>Array.isArray(dataQuality?.limitationCodes)?dataQuality.limitationCodes:[];
const validateFinancialSourceDataResponse=(data,expectedOffset)=>{
  const pagination=data?.pagination;
  const dataQuality=data?.dataQuality;
  const sourceReadiness=dataQuality?.sourceReadiness;
  const validNextOffset=pagination?.hasMore===true
    ? isNonNegativeSafeInteger(pagination.nextOffset)&&pagination.nextOffset>expectedOffset
    : pagination?.nextOffset==null||isNonNegativeSafeInteger(pagination.nextOffset);
  if(
    !isRecord(data)||
    !Array.isArray(data.ownershipAssignments)||
    !Array.isArray(data.bookingCandidates)||
    !Array.isArray(data.invoiceSnapshots)||
    !isRecord(pagination)||
    pagination.offset!==expectedOffset||
    !Number.isSafeInteger(pagination.limit)||
    pagination.limit<1||
    !isNonNegativeSafeInteger(pagination.returned)||
    pagination.returned!==data.bookingCandidates.length||
    typeof pagination.hasMore!=="boolean"||
    !validNextOffset||
    !isRecord(dataQuality)||
    !Array.isArray(dataQuality.missingCurrencyBookingIds)||
    !Array.isArray(dataQuality.missingChannexCurrencyBookingIds)||
    !Array.isArray(dataQuality.missingMinorUnitAmountBookingIds)||
    !isRecord(sourceReadiness)||
    !Array.isArray(sourceReadiness.bookings)||
    !Array.isArray(sourceReadiness.invoices)
  ){
    throw new Error("Invalid financial source data response.");
  }
  return data;
};
const appendPreviewData=(current,next)=>{
  const oldReady=current.dataQuality?.sourceReadiness||{};
  const newReady=next.dataQuality?.sourceReadiness||{};
  const bookingCandidatesById=new Map([...current.bookingCandidates,...(next.bookingCandidates||[])].map((item)=>[item.bookingId,item]));
  const bookingsById=new Map([...(oldReady.bookings||[]),...(newReady.bookings||[])].map((item)=>[item.bookingId,item]));
  const invoicesById=new Map([...(oldReady.invoices||[]),...(newReady.invoices||[])].map((item)=>[item.invoiceId,item]));
  const invoiceSnapshotsById=new Map([...current.invoiceSnapshots,...(next.invoiceSnapshots||[])].map((item)=>[item.invoiceId,item]));
  const bookingCandidates=[...bookingCandidatesById.values()];
  const bookings=[...bookingsById.values()];
  const invoices=[...invoicesById.values()];
  const invoiceSnapshots=[...invoiceSnapshotsById.values()];
  return {
    ...current,
    bookingCandidates,
    invoiceSnapshots,
    dataQuality:{
      ...current.dataQuality,
      missingCurrencyBookingIds:[...new Set([...(current.dataQuality?.missingCurrencyBookingIds||[]),...(next.dataQuality?.missingCurrencyBookingIds||[])])],
      missingChannexCurrencyBookingIds:[...new Set([...(current.dataQuality?.missingChannexCurrencyBookingIds||[]),...(next.dataQuality?.missingChannexCurrencyBookingIds||[])])],
      missingMinorUnitAmountBookingIds:[...new Set([...(current.dataQuality?.missingMinorUnitAmountBookingIds||[]),...(next.dataQuality?.missingMinorUnitAmountBookingIds||[])])],
      limitationCodes:[...new Set([...limitationCodesOf(current.dataQuality),...limitationCodesOf(next.dataQuality)])],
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
  const [onlyBookingsToReview,setOnlyBookingsToReview]=useState(false);
  const [bookingSearchQuery,setBookingSearchQuery]=useState("");
  const [loadingMore,setLoadingMore]=useState(false);
  const [loadMoreError,setLoadMoreError]=useState("");
  const [isExportingSourceCsv,setIsExportingSourceCsv]=useState(false);
  const [exportSourceCsvError,setExportSourceCsvError]=useState("");
  const [onlyInvoicesToReview,setOnlyInvoicesToReview]=useState(false);
  const [invoiceSearchQuery,setInvoiceSearchQuery]=useState("");
  const previewRequestId=useRef(0);
  const loadMoreRequestId=useRef(0);
  const lastExportClickAt=useRef(null);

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

  useEffect(()=>{
    void loadOwners();
    return ()=>{
      ++previewRequestId.current;
      ++loadMoreRequestId.current;
    };
  },[loadOwners]);

  const clearPreviewForCriteriaChange = () => {
    lastExportClickAt.current=null;
    ++previewRequestId.current;
    ++loadMoreRequestId.current;
    setPreviewState({status:"idle"});
    setLoadingMore(false);
    setLoadMoreError("");
    setIsExportingSourceCsv(false);
    setExportSourceCsvError("");
    setOnlyBookingsToReview(false);
    setBookingSearchQuery("");
    setOnlyInvoicesToReview(false);
    setInvoiceSearchQuery("");
  };

  const handlePreview=async(event)=>{
    event.preventDefault();
    lastExportClickAt.current=null;
    const requestId=++previewRequestId.current;
    ++loadMoreRequestId.current;
    setLoadingMore(false);
    setLoadMoreError("");
    setIsExportingSourceCsv(false);
    setExportSourceCsvError("");
    setOnlyBookingsToReview(false);
    setBookingSearchQuery("");
    setOnlyInvoicesToReview(false);
    setInvoiceSearchQuery("");
    const start=dateInputToUtcMidnight(period.startDate);
    const inclusiveEnd=dateInputToUtcMidnight(period.endDate);
    if(start===null||inclusiveEnd===null||inclusiveEnd<start){setPreviewState({status:"error",message:t.invalidDates});return;}
    if(!selectedOwnerId){setPreviewState({status:"error",message:t.selectOwner});return;}
    const request={ownerId:selectedOwnerId,periodStartMs:start,periodEndMs:inclusiveEnd+DAY_MS};
    setPreviewState({status:"loading"});
    try{
      const data=await getFinancialSourceData({...request,limit:PAGE_SIZE,offset:0});
      if(requestId!==previewRequestId.current)return;
      const validatedData=validateFinancialSourceDataResponse(data,0);
      setPreviewState({status:"ready",data:validatedData,request,requestId});
    }catch(error){
      if(requestId===previewRequestId.current)setPreviewState({status:"error",message:errorText(error,t)});
    }
  };

  const handleExportSourceData=async()=>{
    const now=Date.now();
    if(previewState.status!=="ready"||isExportingSourceCsv||loadingMore||(lastExportClickAt.current!==null&&now-lastExportClickAt.current<750))return;
    lastExportClickAt.current=now;

    const activePreviewId=previewState.requestId;
    const exportRequestId=++loadMoreRequestId.current;
    const isCurrentExport=()=>activePreviewId===previewRequestId.current&&exportRequestId===loadMoreRequestId.current;
    let completeData=previewState.data;
    const ownerId=String(completeData.owner?.id||selectedOwnerId||"owner").replace(/[^a-zA-Z0-9_-]/g,"_");
    const filename="owner-statement-source-"+ownerId+"-"+period.startDate+"-to-"+period.endDate+".csv";

    setIsExportingSourceCsv(true);
    setExportSourceCsvError("");
    setLoadMoreError("");

    try{
      while(completeData.pagination.hasMore){
        const expectedOffset=completeData.pagination.nextOffset;
        const response=await getFinancialSourceData({...previewState.request,limit:PAGE_SIZE,offset:expectedOffset});
        if(!isCurrentExport())return;

        const next=validateFinancialSourceDataResponse(response,expectedOffset);
        completeData=appendPreviewData(completeData,next);
        setPreviewState((current)=>current.status==="ready"&&current.requestId===activePreviewId&&isCurrentExport()?{...current,data:completeData}:current);
      }

      if(!isCurrentExport())return;
      downloadOwnerStatementSourceCsv(completeData,filename);
    }catch(error){
      if(isCurrentExport()){
        setExportSourceCsvError(
          error?.status===401?t.errorSignedOut:
          error?.status===403?t.errorForbidden:
          t.exportSourceDataError
        );
      }
    }finally{
      if(isCurrentExport())setIsExportingSourceCsv(false);
    }
  };

  const handleLoadMore=async()=>{
    if(previewState.status!=="ready"||!Number.isSafeInteger(previewState.data.pagination?.nextOffset)||loadingMore||isExportingSourceCsv)return;
    const activePreviewId=previewState.requestId;
    const requestId=++loadMoreRequestId.current;
    setLoadingMore(true);
    setLoadMoreError("");
    const expectedOffset=previewState.data.pagination.nextOffset;
    try{
      const response=await getFinancialSourceData({...previewState.request,limit:PAGE_SIZE,offset:expectedOffset});
      if(activePreviewId!==previewRequestId.current||requestId!==loadMoreRequestId.current)return;
      const next=validateFinancialSourceDataResponse(response,expectedOffset);
      const mergedData=appendPreviewData(previewState.data,next);
      setPreviewState((current)=>current.status==="ready"&&current.requestId===activePreviewId&&activePreviewId===previewRequestId.current&&requestId===loadMoreRequestId.current?{...current,data:mergedData}:current);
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
  const readinessByInvoiceId=new Map((readiness?.invoices||[]).map((item)=>[item.invoiceId,item]));
  const summary=readiness?.summary||{};
  const bookingsToReview=(data?.bookingCandidates||[]).filter((booking)=>bookingNeedsReview(booking,readinessByBookingId)).length;
  const invoicesToReview=(data?.invoiceSnapshots||[]).filter((invoice)=>{
    const check=readinessByInvoiceId.get(invoice.invoiceId);
    return !check||check.missingFields?.length>0;
  }).length;

  return <div className="page-body host-owner-statements">
    <OwnerStatementsHeader t={t}/>
    {ownersState.status==="loading"?<PulseBarsLoader message={t.loadingOwners}/>:null}
    {ownersState.status==="error"?<div className="host-owner-statements-message" role="alert">
      <p>{ownerError}</p>
      {ownersState.error?.status!==401&&ownersState.error?.status!==403?<button type="button" className="host-owner-statements-button" onClick={loadOwners}>{t.retry}</button>:null}
    </div>:null}
    {ownersState.status==="ready"&&ownersState.owners.length===0?<section className="host-owner-statements-empty"><h3>{t.noOwnersTitle}</h3><p>{t.noOwnersDescription}</p></section>:null}
    {ownersState.status==="ready"&&ownersState.owners.length>0?<>
      <OwnerStatementsFilterForm
        owners={ownersState.owners}
        selectedOwnerId={selectedOwnerId}
        period={period}
        isLoading={previewState.status==="loading"}
        t={t}
        onOwnerChange={(event)=>{setSelectedOwnerId(event.target.value);clearPreviewForCriteriaChange();}}
        onStartDateChange={(event)=>{setPeriod((current)=>({...current,startDate:event.target.value}));clearPreviewForCriteriaChange();}}
        onEndDateChange={(event)=>{setPeriod((current)=>({...current,endDate:event.target.value}));clearPreviewForCriteriaChange();}}
        onSubmit={handlePreview}
      />
      {previewState.status==="error"?<div className="host-owner-statements-message" role="alert"><p>{previewState.message}</p></div>:null}
      {previewState.status==="loading"?<PulseBarsLoader message={t.loadingPreview}/>:null}
      {previewState.status==="idle"?<section className="host-owner-statements-empty"><h3>{t.previewPromptTitle}</h3><p>{t.previewPromptDescription}</p></section>:null}
      {data?<>
        <OwnerStatementsPreviewSummary data={data} summary={summary} bookingsToReview={bookingsToReview} invoicesToReview={invoicesToReview} t={t} onExportSourceData={handleExportSourceData} isExportingSourceCsv={isExportingSourceCsv} isLoadingMore={loadingMore} exportSourceCsvError={exportSourceCsvError}/>
        <SourceLimitations codes={limitationCodesOf(data.dataQuality)} t={t}/>
        <OwnershipAssignmentsTable assignments={data.ownershipAssignments} language={activeLanguage} t={t}/>
        <BookingCandidatesTable
          bookings={data.bookingCandidates}
          readinessByBookingId={readinessByBookingId}
          onlyBookingsToReview={onlyBookingsToReview}
          onOnlyBookingsToReviewChange={setOnlyBookingsToReview}
          bookingSearchQuery={bookingSearchQuery}
          onBookingSearchQueryChange={setBookingSearchQuery}
          language={activeLanguage}
          pagination={data.pagination}
          loadingMore={loadingMore}
          isExportingSourceCsv={isExportingSourceCsv}
          loadMoreError={loadMoreError}
          t={t}
          onLoadMore={handleLoadMore}
        />
        <InvoiceSnapshotsTable
          invoices={data.invoiceSnapshots}
          readinessByInvoiceId={readinessByInvoiceId}
          onlyInvoicesToReview={onlyInvoicesToReview}
          onOnlyInvoicesToReviewChange={setOnlyInvoicesToReview}
          invoiceSearchQuery={invoiceSearchQuery}
          onInvoiceSearchQueryChange={setInvoiceSearchQuery}
          t={t}
        />
      </>:null}
    </>:null}
  </div>;
};

export default HostOwnerStatements;
