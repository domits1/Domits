import React from "react";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {MemoryRouter,Route,Routes} from "react-router-dom";
import {LanguageContext} from "../../../../context/LanguageContext";
import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import {getFinancialSourceData,listOwners} from "../services/ownerService";
import {downloadOwnerStatementSourceCsv} from "../utils/ownerStatementSourceCsv";
import OwnerManagementLayout from "./OwnerManagementLayout";
import HostOwnerStatements from "./HostOwnerStatementsSourcePreview";

jest.mock("../services/ownerService",()=>({getFinancialSourceData:jest.fn(),listOwners:jest.fn()}));
jest.mock("../utils/ownerStatementSourceCsv",()=>({downloadOwnerStatementSourceCsv:jest.fn()}));

const owner={id:"owner-1",first_name:"Anna",last_name:"de Vries",company_name:null,email:"anna@example.com",status:"active"};
const secondOwner={id:"owner-2",first_name:"Omar",last_name:"Jansen",company_name:null,email:"omar@example.com",status:"active"};
const preview={
  owner:{id:"owner-1",owner_type:"individual",status:"active"},
  reportingWindow:{startInclusiveMs:Date.UTC(2026,11,1),endExclusiveMs:Date.UTC(2027,0,1)},
  ownershipAssignments:[{ownerId:"owner-1",propertyId:"property-1",propertyTitle:"Canal House",ownershipBasisPoints:10000,effectiveFromMs:Date.UTC(2026,0,1),effectiveToMs:null}],
  bookingCandidates:[{bookingId:"booking-1",propertyId:"property-1",propertyTitle:"Canal House",bookingType:"direct",status:"checked_out",arrivalDateMs:Date.UTC(2026,11,10),departureDateMs:Date.UTC(2026,11,12),rawTotalPrice:"125.00",rawTotalPriceMinor:null,currency:"EUR"}],
  invoiceSnapshots:[{invoiceId:"invoice-1",invoiceNumber:"INV-001",bookingId:"booking-1",propertyId:"property-1",propertyTitle:"Canal House",grossAmount:"125.00",grossAmountMinor:null,currency:"EUR",status:"issued"}],
  pagination:{limit:100,offset:0,returned:1,hasMore:false,nextOffset:null},
  dataQuality:{
    missingCurrencyBookingIds:[],missingChannexCurrencyBookingIds:[],missingMinorUnitAmountBookingIds:["booking-1"],
    limitationCodes:["accounting_period_attribution_unapproved","stripe_settlement_data_unavailable"],
    sourceReadiness:{
      calculationEnabled:false,
      bookings:[{bookingId:"booking-1",amountAndCurrencyStatus:"incomplete",blockers:["missing_minor_unit_amount"],refundReviewRequired:true}],
      invoices:[{invoiceId:"invoice-1",missingFields:["grossAmountMinor"]}],
      summary:{bookingCount:1,bookingsWithCompleteAmountAndCurrency:0,bookingsWithBlockers:1,bookingsRequiringRefundReview:1,invoiceCount:1,invoicesWithMissingSnapshotFields:1},
    },
  },
};

const renderAt=(pathname="/owners/statements",language="en")=>render(
  <LanguageContext.Provider value={{language,setLanguage:jest.fn()}}>
    <MemoryRouter initialEntries={[pathname]}>
      <Routes><Route path="/owners" element={<OwnerManagementLayout/>}>
        <Route index element={<div>Owners page</div>}/>
        <Route path="statements" element={<HostOwnerStatements/>}/>
      </Route></Routes>
    </MemoryRouter>
  </LanguageContext.Provider>
);

const createInvoicePreview = ({
  invoiceSnapshots = preview.invoiceSnapshots,
  invoices = preview.dataQuality.sourceReadiness.invoices,
  summary = {},
} = {}) => ({
  ...preview,
  invoiceSnapshots,
  dataQuality: {
    ...preview.dataQuality,
    sourceReadiness: {
      ...preview.dataQuality.sourceReadiness,
      invoices,
      summary: {
        ...preview.dataQuality.sourceReadiness.summary,
        ...summary,
      },
    },
  },
});

const renderBookingPreview = async (data) => {
  getFinancialSourceData.mockResolvedValueOnce(data);
  const view=renderAt();
  await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
  fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
  await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});
  return view;
};

const renderInvoicePreview = async (data) => {
  getFinancialSourceData.mockResolvedValueOnce(data);
  renderAt();
  await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
  fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
  await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});
};

const renderSourcePreview = renderInvoicePreview;

beforeEach(()=>{jest.clearAllMocks();listOwners.mockResolvedValue([owner]);getFinancialSourceData.mockResolvedValue(preview);});

describe("HostOwnerStatements",()=>{
  test("loads owners and shows the read-only preview form",async()=>{
    renderAt();
    expect(await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel})).toBeTruthy();
    expect(screen.getByText(en.hostOwnerStatements.previewPromptTitle)).toBeTruthy();
    expect(listOwners).toHaveBeenCalledTimes(1);
  });

  test("shows a retry action when the standalone source preview cannot load owners",async()=>{
    listOwners.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    renderAt();

    expect(await screen.findByRole("alert")).toBeTruthy();
    const retry=screen.getByRole("button",{name:en.hostOwnerStatements.retry});
    listOwners.mockResolvedValueOnce([owner]);
    fireEvent.click(retry);

    expect(await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel})).toBeTruthy();
  });

  test("requests an owner preview with an end-exclusive date range and shows source warnings",async()=>{
    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.change(screen.getByLabelText(en.hostOwnerStatements.startDateLabel),{target:{value:"2026-12-01"}});
    fireEvent.change(screen.getByLabelText(en.hostOwnerStatements.endDateLabel),{target:{value:"2026-12-31"}});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});
    expect(getFinancialSourceData).toHaveBeenCalledWith({ownerId:"owner-1",periodStartMs:Date.UTC(2026,11,1),periodEndMs:Date.UTC(2027,0,1),limit:100,offset:0});
    expect(screen.getAllByText("booking-1").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Canal House").length).toBe(3);
    expect(screen.getByText(en.hostOwnerStatements.missingMinorUnitAmount)).toBeTruthy();
    expect(screen.getByText(en.hostOwnerStatements.refundReview)).toBeTruthy();
    expect(screen.getByText(en.hostOwnerStatements.invoiceMissingGrossAmountMinor)).toBeTruthy();
    expect(screen.getByText(en.hostOwnerStatements.invoicesToReview)).toBeTruthy();
    expect(screen.getByText(en.hostOwnerStatements.sourcePreviewNote)).toBeTruthy();
    expect(screen.getByRole("heading",{name:en.hostOwnerStatements.knownLimitationsTitle})).toBeTruthy();
    expect(screen.getByText(en.hostOwnerStatements.limitationPeriodAttribution)).toBeTruthy();
    expect(screen.getByText(en.hostOwnerStatements.limitationStripeSettlement)).toBeTruthy();
    expect(screen.queryByText(/net owner earnings|amount payable/i)).toBeNull();
  });


  test("keeps the source preview available when limitation metadata is not an array",async()=>{
    const malformedLimitationsPreview={
      ...preview,
      dataQuality:{...preview.dataQuality,limitationCodes:{unexpected:"shape"}},
    };
    await renderSourcePreview(malformedLimitationsPreview);

    expect(screen.getAllByText("booking-1").length).toBeGreaterThan(0);
    expect(screen.queryByRole("heading",{name:en.hostOwnerStatements.knownLimitationsTitle})).toBeNull();
  });

  test("loads every remaining booking page and de-duplicates records before exporting CSV",async()=>{
    const firstPage={
      ...preview,
      pagination:{...preview.pagination,hasMore:true,nextOffset:100},
    };
    const repeatedBooking={...preview.bookingCandidates[0],rawTotalPrice:"130.00"};
    const nextBooking={...preview.bookingCandidates[0],bookingId:"booking-2",rawTotalPrice:"200.00"};
    const nextInvoice={...preview.invoiceSnapshots[0],invoiceId:"invoice-2",invoiceNumber:"INV-002",bookingId:"booking-2"};
    const nextPage={
      ...preview,
      bookingCandidates:[repeatedBooking,nextBooking],
      invoiceSnapshots:[preview.invoiceSnapshots[0],nextInvoice],
      pagination:{limit:100,offset:100,returned:2,hasMore:false,nextOffset:null},
      dataQuality:{
        ...preview.dataQuality,
        missingCurrencyBookingIds:[],
        missingChannexCurrencyBookingIds:[],
        missingMinorUnitAmountBookingIds:[],
        sourceReadiness:{
          ...preview.dataQuality.sourceReadiness,
          bookings:[
            {bookingId:"booking-1",amountAndCurrencyStatus:"complete",blockers:[],refundReviewRequired:false},
            {bookingId:"booking-2",amountAndCurrencyStatus:"complete",blockers:[],refundReviewRequired:false},
          ],
          invoices:[
            {invoiceId:"invoice-1",missingFields:[]},
            {invoiceId:"invoice-2",missingFields:[]},
          ],
          summary:{bookingCount:2,bookingsWithCompleteAmountAndCurrency:2,bookingsWithBlockers:0,bookingsRequiringRefundReview:0,invoiceCount:2,invoicesWithMissingSnapshotFields:0},
        },
      },
    };
    getFinancialSourceData.mockResolvedValueOnce(firstPage).mockResolvedValueOnce(nextPage);

    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.change(screen.getByLabelText(en.hostOwnerStatements.startDateLabel),{target:{value:"2026-12-01"}});
    fireEvent.change(screen.getByLabelText(en.hostOwnerStatements.endDateLabel),{target:{value:"2026-12-31"}});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});

    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.exportSourceData}));

    const bookingRegion=screen.getByRole("region",{name:en.hostOwnerStatements.bookingCandidatesTitle});
    expect(await within(bookingRegion).findByText("booking-2")).toBeTruthy();
    expect(getFinancialSourceData).toHaveBeenLastCalledWith({
      ownerId:"owner-1",
      periodStartMs:Date.UTC(2026,11,1),
      periodEndMs:Date.UTC(2027,0,1),
      limit:100,
      offset:100,
    });
    expect(downloadOwnerStatementSourceCsv).toHaveBeenCalledWith(
      expect.objectContaining({
        bookingCandidates:expect.arrayContaining([
          expect.objectContaining({bookingId:"booking-1",rawTotalPrice:"130.00"}),
          expect.objectContaining({bookingId:"booking-2"}),
        ]),
        invoiceSnapshots:expect.arrayContaining([
          expect.objectContaining({invoiceId:"invoice-1"}),
          expect.objectContaining({invoiceId:"invoice-2"}),
        ]),
        pagination:expect.objectContaining({hasMore:false}),
      }),
      "owner-statement-source-owner-1-2026-12-01-to-2026-12-31.csv"
    );
    const exportedData=downloadOwnerStatementSourceCsv.mock.calls[0][0];
    expect(exportedData.bookingCandidates).toHaveLength(2);
    expect(exportedData.dataQuality.sourceReadiness.bookings).toHaveLength(2);
    expect(exportedData.invoiceSnapshots).toHaveLength(2);
    expect(exportedData.dataQuality.sourceReadiness.invoices).toHaveLength(2);
    expect(screen.getByText(en.hostOwnerStatements.exportSourceDataNote)).toBeTruthy();
  });

  test("loads more source records when limitation metadata is not an array",async()=>{
    const firstPage={...preview,pagination:{...preview.pagination,hasMore:true,nextOffset:100}};
    const nextPage={
      ...preview,
      bookingCandidates:[{...preview.bookingCandidates[0],bookingId:"booking-2"}],
      pagination:{limit:100,offset:100,returned:1,hasMore:false,nextOffset:null},
      dataQuality:{...preview.dataQuality,limitationCodes:{unexpected:"shape"}},
    };
    getFinancialSourceData.mockResolvedValueOnce(firstPage).mockResolvedValueOnce(nextPage);

    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.loadMore}));

    const bookingRegion=screen.getByRole("region",{name:en.hostOwnerStatements.bookingCandidatesTitle});
    expect(await within(bookingRegion).findByText("booking-2")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.exportSourceData}));
    await waitFor(()=>expect(downloadOwnerStatementSourceCsv).toHaveBeenCalledTimes(1));
  });

  test("ignores an immediate second export click",async()=>{
    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});

    const exportButton=screen.getByRole("button",{name:en.hostOwnerStatements.exportSourceData});
    fireEvent.click(exportButton);
    fireEvent.click(exportButton);

    await waitFor(()=>expect(downloadOwnerStatementSourceCsv).toHaveBeenCalledTimes(1));
  });

  test("does not export a partial CSV when loading a remaining booking page fails",async()=>{
    const firstPage={
      ...preview,
      pagination:{...preview.pagination,hasMore:true,nextOffset:100},
    };
    getFinancialSourceData.mockResolvedValueOnce(firstPage).mockRejectedValueOnce(new Error("network failure"));

    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});

    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.exportSourceData}));

    expect(await screen.findByText(en.hostOwnerStatements.exportSourceDataError)).toBeTruthy();
    expect(downloadOwnerStatementSourceCsv).not.toHaveBeenCalled();
  });

  test("does not export stale source data when the owner changes during export",async()=>{
    listOwners.mockResolvedValue([owner,secondOwner]);
    const firstPage={
      ...preview,
      pagination:{...preview.pagination,hasMore:true,nextOffset:100},
    };
    let resolveNextPage;
    const pendingNextPage=new Promise((resolve)=>{resolveNextPage=resolve;});
    getFinancialSourceData.mockResolvedValueOnce(firstPage).mockReturnValueOnce(pendingNextPage);

    renderAt();
    const ownerSelect=await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});

    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.exportSourceData}));
    expect(await screen.findByText(en.hostOwnerStatements.exportingSourceData)).toBeTruthy();

    fireEvent.change(ownerSelect,{target:{value:"owner-2"}});
    expect(await screen.findByText(en.hostOwnerStatements.previewPromptTitle)).toBeTruthy();

    await act(async()=>{
      resolveNextPage({
        ...preview,
        bookingCandidates:[{...preview.bookingCandidates[0],bookingId:"stale-booking"}],
        invoiceSnapshots:[],
        pagination:{limit:100,offset:100,returned:1,hasMore:false,nextOffset:null},
      });
      await pendingNextPage;
    });

    expect(downloadOwnerStatementSourceCsv).not.toHaveBeenCalled();
    expect(screen.queryByText("stale-booking")).toBeNull();
  });


  test("does not export source data after the page unmounts",async()=>{
    const firstPage={
      ...preview,
      pagination:{...preview.pagination,hasMore:true,nextOffset:100},
    };
    let resolveNextPage;
    const pendingNextPage=new Promise((resolve)=>{resolveNextPage=resolve;});
    getFinancialSourceData.mockResolvedValueOnce(firstPage).mockReturnValueOnce(pendingNextPage);

    const {unmount}=renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});

    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.exportSourceData}));
    expect(await screen.findByText(en.hostOwnerStatements.exportingSourceData)).toBeTruthy();

    unmount();
    await act(async()=>{
      resolveNextPage({
        ...preview,
        bookingCandidates:[{...preview.bookingCandidates[0],bookingId:"unmounted-booking"}],
        invoiceSnapshots:[],
        pagination:{limit:100,offset:100,returned:1,hasMore:false,nextOffset:null},
      });
      await pendingNextPage;
    });

    expect(downloadOwnerStatementSourceCsv).not.toHaveBeenCalled();
  });

  test("keeps the source preview available when optional limitation codes are missing",async()=>{
    const previewWithoutLimitations={
      ...preview,
      dataQuality:{...preview.dataQuality,limitationCodes:undefined},
    };
    getFinancialSourceData.mockResolvedValueOnce(previewWithoutLimitations);

    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));

    expect(await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle})).toBeTruthy();
    expect(screen.getAllByText("booking-1").length).toBeGreaterThan(0);
    expect(screen.queryByRole("heading",{name:en.hostOwnerStatements.knownLimitationsTitle})).toBeNull();
  });

  test("counts bookings without readiness metadata as requiring review",async()=>{
    const missingReadinessPreview={
      ...preview,
      dataQuality:{
        ...preview.dataQuality,
        sourceReadiness:{
          ...preview.dataQuality.sourceReadiness,
          bookings:[],
          summary:{...preview.dataQuality.sourceReadiness.summary,bookingsWithCompleteAmountAndCurrency:0,bookingsWithBlockers:0,bookingsRequiringRefundReview:0},
        },
      },
    };
    getFinancialSourceData.mockResolvedValueOnce(missingReadinessPreview);

    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});

    expect(screen.getByText(en.hostOwnerStatements.readinessUnavailable)).toBeTruthy();
    const reviewLabel=screen.getByText(en.hostOwnerStatements.bookingsToReview);
    expect(reviewLabel.parentElement.querySelector("strong").textContent).toBe("1");
  });

  test("shows complete invoice snapshot readiness when all required fields are present",async()=>{
    const completePreview={
      ...preview,
      dataQuality:{
        ...preview.dataQuality,
        sourceReadiness:{
          ...preview.dataQuality.sourceReadiness,
          invoices:[{invoiceId:"invoice-1",missingFields:[]}],
          summary:{...preview.dataQuality.sourceReadiness.summary,invoicesWithMissingSnapshotFields:0},
        },
      },
    };
    getFinancialSourceData.mockResolvedValueOnce(completePreview);

    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));

    expect(await screen.findByText(en.hostOwnerStatements.invoiceSnapshotFieldsPresent)).toBeTruthy();
    expect(screen.getByText(en.hostOwnerStatements.invoicesToReview)).toBeTruthy();
  });

  test("counts invoice snapshots without readiness metadata as requiring review",async()=>{
    const missingReadinessPreview={
      ...preview,
      dataQuality:{
        ...preview.dataQuality,
        sourceReadiness:{
          ...preview.dataQuality.sourceReadiness,
          invoices:[],
          summary:{...preview.dataQuality.sourceReadiness.summary,invoiceCount:0,invoicesWithMissingSnapshotFields:0},
        },
      },
    };
    getFinancialSourceData.mockResolvedValueOnce(missingReadinessPreview);

    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});

    expect(screen.getByText(en.hostOwnerStatements.readinessUnavailable)).toBeTruthy();
    const reviewLabel=screen.getByText(en.hostOwnerStatements.invoicesToReview);
    expect(reviewLabel.parentElement.querySelector("strong").textContent).toBe("1");
  });

  test("filters blocker-only and refund-only bookings and restores all rows when cleared",async()=>{
    const refundReviewBooking={...preview.bookingCandidates[0],bookingId:"booking-2",propertyTitle:"Refund Review House"};
    const completeBooking={...preview.bookingCandidates[0],bookingId:"booking-3",propertyTitle:"Complete House"};
    const threeBookingPreview={
      ...preview,
      bookingCandidates:[preview.bookingCandidates[0],refundReviewBooking,completeBooking],
      pagination:{...preview.pagination,returned:3},
      dataQuality:{
        ...preview.dataQuality,
        sourceReadiness:{
          ...preview.dataQuality.sourceReadiness,
          bookings:[
            {bookingId:"booking-1",blockers:["missing_minor_unit_amount"],refundReviewRequired:false},
            {bookingId:"booking-2",blockers:[],refundReviewRequired:true},
            {bookingId:"booking-3",blockers:[],refundReviewRequired:false},
          ],
          summary:{...preview.dataQuality.sourceReadiness.summary,bookingCount:3,bookingsWithCompleteAmountAndCurrency:2,bookingsWithBlockers:1,bookingsRequiringRefundReview:1},
        },
      },
    };
    await renderBookingPreview(threeBookingPreview);

    const bookingRegion=screen.getByRole("region",{name:en.hostOwnerStatements.bookingCandidatesTitle});
    const filter=within(bookingRegion).getByRole("checkbox",{name:en.hostOwnerStatements.onlyBookingsToReview});
    fireEvent.click(filter);

    expect(within(bookingRegion).getByText("booking-1")).toBeTruthy();
    expect(within(bookingRegion).getByText("booking-2")).toBeTruthy();
    expect(within(bookingRegion).queryByText("booking-3")).toBeNull();

    fireEvent.click(filter);
    expect(within(bookingRegion).getByText("booking-3")).toBeTruthy();
  });

  test("keeps a booking without readiness metadata visible when the review filter is enabled",async()=>{
    const missingReadinessPreview={
      ...preview,
      dataQuality:{
        ...preview.dataQuality,
        sourceReadiness:{
          ...preview.dataQuality.sourceReadiness,
          bookings:[],
          summary:{...preview.dataQuality.sourceReadiness.summary,bookingsWithCompleteAmountAndCurrency:0,bookingsWithBlockers:0,bookingsRequiringRefundReview:0},
        },
      },
    };
    await renderBookingPreview(missingReadinessPreview);

    const bookingRegion=screen.getByRole("region",{name:en.hostOwnerStatements.bookingCandidatesTitle});
    fireEvent.click(within(bookingRegion).getByRole("checkbox",{name:en.hostOwnerStatements.onlyBookingsToReview}));

    expect(within(bookingRegion).getByText("booking-1")).toBeTruthy();
    const reviewLabel=screen.getByText(en.hostOwnerStatements.bookingsToReview);
    expect(reviewLabel.parentElement.querySelector("strong").textContent).toBe("1");
  });

  test("loads more booking candidates while the review filter is enabled",async()=>{
    const firstPage={
      ...preview,
      bookingCandidates:[{...preview.bookingCandidates[0],bookingId:"booking-1"}],
      pagination:{...preview.pagination,returned:1,hasMore:true,nextOffset:100},
      dataQuality:{
        ...preview.dataQuality,
        sourceReadiness:{
          ...preview.dataQuality.sourceReadiness,
          bookings:[{bookingId:"booking-1",blockers:[],refundReviewRequired:false}],
          summary:{...preview.dataQuality.sourceReadiness.summary,bookingCount:1,bookingsWithCompleteAmountAndCurrency:1,bookingsWithBlockers:0,bookingsRequiringRefundReview:0},
        },
      },
    };
    const secondPage={
      ...preview,
      bookingCandidates:[{...preview.bookingCandidates[0],bookingId:"booking-2"}],
      invoiceSnapshots:[],
      pagination:{...preview.pagination,offset:100,returned:1,hasMore:false,nextOffset:null},
      dataQuality:{
        ...preview.dataQuality,
        sourceReadiness:{
          ...preview.dataQuality.sourceReadiness,
          bookings:[{bookingId:"booking-2",blockers:[],refundReviewRequired:true}],
          invoices:[],
          summary:{...preview.dataQuality.sourceReadiness.summary,bookingCount:1,bookingsWithCompleteAmountAndCurrency:1,bookingsWithBlockers:0,bookingsRequiringRefundReview:1,invoiceCount:0,invoicesWithMissingSnapshotFields:0},
        },
      },
    };
    getFinancialSourceData.mockResolvedValueOnce(firstPage).mockResolvedValueOnce(secondPage);

    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});

    const bookingRegion=screen.getByRole("region",{name:en.hostOwnerStatements.bookingCandidatesTitle});
    const filter=within(bookingRegion).getByRole("checkbox",{name:en.hostOwnerStatements.onlyBookingsToReview});
    fireEvent.click(filter);
    expect(within(bookingRegion).queryByText("booking-1")).toBeNull();

    fireEvent.click(within(bookingRegion).getByRole("button",{name:en.hostOwnerStatements.loadMore}));

    expect(await within(bookingRegion).findByText("booking-2")).toBeTruthy();
    expect(within(bookingRegion).queryByText("booking-1")).toBeNull();
    const reviewLabel=screen.getByText(en.hostOwnerStatements.bookingsToReview);
    expect(reviewLabel.parentElement.querySelector("strong").textContent).toBe("1");
    expect(getFinancialSourceData).toHaveBeenCalledTimes(2);
  });

  test("shows both booking review-filter empty states",async()=>{
    const noBookings={
      ...preview,
      bookingCandidates:[],
      pagination:{...preview.pagination,returned:0,hasMore:false,nextOffset:null},
      dataQuality:{
        ...preview.dataQuality,
        missingCurrencyBookingIds:[],
        missingChannexCurrencyBookingIds:[],
        missingMinorUnitAmountBookingIds:[],
        sourceReadiness:{
          ...preview.dataQuality.sourceReadiness,
          bookings:[],
          summary:{...preview.dataQuality.sourceReadiness.summary,bookingCount:0,bookingsWithCompleteAmountAndCurrency:0,bookingsWithBlockers:0,bookingsRequiringRefundReview:0},
        },
      },
    };
    const firstRender=await renderBookingPreview(noBookings);
    const firstRegion=screen.getByRole("region",{name:en.hostOwnerStatements.bookingCandidatesTitle});
    fireEvent.click(within(firstRegion).getByRole("checkbox",{name:en.hostOwnerStatements.onlyBookingsToReview}));
    expect(within(firstRegion).getByText(en.hostOwnerStatements.noBookingsNeedReview)).toBeTruthy();
    firstRender.unmount();

    getFinancialSourceData.mockResolvedValueOnce({
      ...noBookings,
      pagination:{...noBookings.pagination,hasMore:true,nextOffset:100},
    });
    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});
    const secondRegion=screen.getByRole("region",{name:en.hostOwnerStatements.bookingCandidatesTitle});
    fireEvent.click(within(secondRegion).getByRole("checkbox",{name:en.hostOwnerStatements.onlyBookingsToReview}));
    expect(within(secondRegion).getByText(en.hostOwnerStatements.noLoadedBookingsNeedReview)).toBeTruthy();
  });

  test("filters invoice snapshots to records that need review",async()=>{
    const completeInvoice={
      ...preview.invoiceSnapshots[0],
      invoiceId:"invoice-2",
      invoiceNumber:"INV-002",
      bookingId:"booking-2",
      grossAmount:"200.00",
      grossAmountMinor:"20000",
    };
    const twoInvoicePreview=createInvoicePreview({
      invoiceSnapshots:[...preview.invoiceSnapshots,completeInvoice],
      invoices:[
        ...preview.dataQuality.sourceReadiness.invoices,
        {invoiceId:"invoice-2",missingFields:[]},
      ],
      summary:{invoiceCount:2,invoicesWithMissingSnapshotFields:1},
    });
    await renderSourcePreview(twoInvoicePreview);

    const invoiceRegion=screen.getByRole("region",{name:en.hostOwnerStatements.invoiceSnapshotsTitle});
    const filter=screen.getByRole("checkbox",{name:en.hostOwnerStatements.onlyInvoicesToReview});
    fireEvent.click(filter);

    expect(within(invoiceRegion).getByText("INV-001")).toBeTruthy();
    expect(within(invoiceRegion).queryByText("INV-002")).toBeNull();

    fireEvent.click(filter);
    expect(within(invoiceRegion).getByText("INV-002")).toBeTruthy();
  });

  test("searches loaded invoice snapshots by invoice number, booking and status",async()=>{
    const completeInvoice={
      ...preview.invoiceSnapshots[0],
      invoiceId:"invoice-2",
      invoiceNumber:"INV-002",
      bookingId:"booking-2",
      grossAmount:"200.00",
      grossAmountMinor:"20000",
      status:"confirmed",
    };
    const twoInvoicePreview=createInvoicePreview({
      invoiceSnapshots:[...preview.invoiceSnapshots,completeInvoice],
      invoices:[
        ...preview.dataQuality.sourceReadiness.invoices,
        {invoiceId:"invoice-2",missingFields:[]},
      ],
      summary:{invoiceCount:2},
    });
    await renderSourcePreview(twoInvoicePreview);

    const invoiceRegion=screen.getByRole("region",{name:en.hostOwnerStatements.invoiceSnapshotsTitle});
    const search=screen.getByRole("searchbox",{name:en.hostOwnerStatements.searchLoadedInvoices});

    fireEvent.change(search,{target:{value:"  inv-002  "}});
    expect(within(invoiceRegion).getByText("INV-002")).toBeTruthy();
    expect(within(invoiceRegion).queryByText("INV-001")).toBeNull();

    fireEvent.change(search,{target:{value:"booking-1"}});
    expect(within(invoiceRegion).getByText("INV-001")).toBeTruthy();
    expect(within(invoiceRegion).queryByText("INV-002")).toBeNull();

    fireEvent.change(search,{target:{value:"confirmed"}});
    expect(within(invoiceRegion).getByText("INV-002")).toBeTruthy();

    fireEvent.change(search,{target:{value:"no-match"}});
    expect(within(invoiceRegion).getByText(en.hostOwnerStatements.noInvoiceSearchResults)).toBeTruthy();
  });

  test("shows the invoice review-filter empty state when all snapshots are complete",async()=>{
    const completePreview=createInvoicePreview({
      invoices:[{invoiceId:"invoice-1",missingFields:[]}],
      summary:{invoicesWithMissingSnapshotFields:0},
    });
    await renderSourcePreview(completePreview);

    fireEvent.click(screen.getByRole("checkbox",{name:en.hostOwnerStatements.onlyInvoicesToReview}));

    const invoiceRegion=screen.getByRole("region",{name:en.hostOwnerStatements.invoiceSnapshotsTitle});
    expect(within(invoiceRegion).getByText(en.hostOwnerStatements.noInvoicesNeedReview)).toBeTruthy();
  });

  test("clears the preview when the owner or reporting dates change",async()=>{
    listOwners.mockResolvedValue([owner,secondOwner]);
    const secondOwnerPreview={
      ...preview,
      owner:{...preview.owner,id:"owner-2"},
      ownershipAssignments:[],
      bookingCandidates:[{...preview.bookingCandidates[0],bookingId:"booking-2"}],
      invoiceSnapshots:[],
    };
    getFinancialSourceData.mockResolvedValueOnce(preview).mockResolvedValueOnce(secondOwnerPreview);

    renderAt();
    const ownerSelect=await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    const previewButton=()=>screen.getByRole("button",{name:en.hostOwnerStatements.previewButton});

    fireEvent.click(previewButton());
    await screen.findAllByText("booking-1");

    fireEvent.change(ownerSelect,{target:{value:"owner-2"}});
    expect(await screen.findByText(en.hostOwnerStatements.previewPromptTitle)).toBeTruthy();
    expect(screen.queryByText("booking-1")).toBeNull();

    fireEvent.click(previewButton());
    await screen.findByText("booking-2");

    fireEvent.change(screen.getByLabelText(en.hostOwnerStatements.startDateLabel),{target:{value:"2026-12-02"}});
    expect(await screen.findByText(en.hostOwnerStatements.previewPromptTitle)).toBeTruthy();
    expect(screen.queryByText("booking-2")).toBeNull();
  });

  test("does not restore an in-flight preview after its criteria change",async()=>{
    listOwners.mockResolvedValue([owner,secondOwner]);
    let resolvePreview;
    const pendingPreview=new Promise((resolve)=>{resolvePreview=resolve;});
    getFinancialSourceData.mockReturnValueOnce(pendingPreview);

    renderAt();
    const ownerSelect=await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    fireEvent.change(ownerSelect,{target:{value:"owner-2"}});

    expect(await screen.findByText(en.hostOwnerStatements.previewPromptTitle)).toBeTruthy();
    await act(async()=>{resolvePreview(preview);await pendingPreview;});

    expect(screen.queryByText("booking-1")).toBeNull();
    expect(screen.getByText(en.hostOwnerStatements.previewPromptTitle)).toBeTruthy();
  });

  test("marks the booking count as partial when more candidates are available",async()=>{
    getFinancialSourceData.mockResolvedValueOnce({
      ...preview,
      pagination:{...preview.pagination,hasMore:true,nextOffset:100},
    });

    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));

    expect(await screen.findByText(en.hostOwnerStatements.moreBookingCandidatesAvailable)).toBeTruthy();
  });

  test("rejects an initial preview response without invoice snapshots",async()=>{
    getFinancialSourceData.mockResolvedValueOnce({...preview,invoiceSnapshots:undefined});
    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.hostOwnerStatements.previewLoadError);
    expect(screen.queryByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle})).toBeNull();
  });

  test.each(["bookingCandidates","invoiceSnapshots"])("handles a pagination response without %s",async(missingField)=>{
    const firstPage={...preview,pagination:{...preview.pagination,hasMore:true,nextOffset:100}};
    const invalidNextPage={...preview,pagination:{...preview.pagination,offset:100},[missingField]:undefined};
    getFinancialSourceData.mockResolvedValueOnce(firstPage).mockResolvedValueOnce(invalidNextPage);
    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.loadMore}));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.hostOwnerStatements.previewLoadError);
    expect(screen.getAllByText("booking-1").length).toBeGreaterThan(0);
  });

  test("ignores a late pagination response after a new owner preview is loaded",async()=>{
    listOwners.mockResolvedValue([owner,secondOwner]);
    const firstPreview={...preview,pagination:{...preview.pagination,hasMore:true,nextOffset:100}};
    const secondPreview={
      ...preview,
      owner:{...preview.owner,id:"owner-2"},
      bookingCandidates:[{...preview.bookingCandidates[0],bookingId:"booking-2"}],
      invoiceSnapshots:[],
      pagination:{...preview.pagination,hasMore:false,nextOffset:null},
    };
    const stalePage={
      ...preview,
      bookingCandidates:[{...preview.bookingCandidates[0],bookingId:"booking-old"}],
      invoiceSnapshots:[],
      pagination:{limit:100,offset:100,returned:1,hasMore:false,nextOffset:null},
    };
    let resolvePage;
    const pendingPage=new Promise((resolve)=>{resolvePage=resolve;});
    getFinancialSourceData.mockResolvedValueOnce(firstPreview).mockReturnValueOnce(pendingPage).mockResolvedValueOnce(secondPreview);

    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByRole("heading",{name:en.hostOwnerStatements.sourcePreviewTitle});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.loadMore}));

    fireEvent.change(screen.getByRole("combobox",{name:en.hostOwnerStatements.ownerLabel}),{target:{value:"owner-2"}});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByText("booking-2");
    expect(getFinancialSourceData).toHaveBeenLastCalledWith(expect.objectContaining({ownerId:"owner-2",offset:0}));

    await act(async()=>{resolvePage(stalePage);await pendingPage;});
    expect(screen.queryByText("booking-old")).toBeNull();
    expect(screen.getByText("booking-2")).toBeTruthy();
  });

  test("shows the empty state when no owners exist",async()=>{
    listOwners.mockResolvedValue([]);
    renderAt();
    expect(await screen.findByText(en.hostOwnerStatements.noOwnersDescription)).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  test("shows a clear message for an invalid date range",async()=>{
    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.change(screen.getByLabelText(en.hostOwnerStatements.startDateLabel),{target:{value:"2026-12-20"}});
    fireEvent.change(screen.getByLabelText(en.hostOwnerStatements.endDateLabel),{target:{value:"2026-12-10"}});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    expect((await screen.findByRole("alert")).textContent).toContain(en.hostOwnerStatements.invalidDates);
    expect(getFinancialSourceData).not.toHaveBeenCalled();
  });

  test("keeps statements navigation active and uses the selected language",async()=>{
    renderAt("/owners/statements","nl");
    expect(await screen.findByRole("combobox",{name:nl.hostOwnerStatements.ownerLabel})).toBeTruthy();
    expect(screen.getByRole("link",{name:nl.ownerManagementNavigation.statements}).getAttribute("aria-current")).toBe("page");
  });

  test("searches loaded bookings by property title, status and booking ID",async()=>{
    const secondBooking={
      ...preview.bookingCandidates[0],
      bookingId:"booking-2",
      propertyId:"property-2",
      propertyTitle:"Harbor Flat",
      status:"confirmed",
      bookingType:"channex",
    };
    const searchablePreview={
      ...preview,
      bookingCandidates:[...preview.bookingCandidates,secondBooking],
      pagination:{...preview.pagination,returned:2},
      dataQuality:{
        ...preview.dataQuality,
        sourceReadiness:{
          ...preview.dataQuality.sourceReadiness,
          bookings:[
            ...preview.dataQuality.sourceReadiness.bookings,
            {bookingId:"booking-2",amountAndCurrencyStatus:"complete",blockers:[],refundReviewRequired:false},
          ],
        },
      },
    };
    getFinancialSourceData.mockResolvedValueOnce(searchablePreview);
    renderAt();
    await screen.findByRole("combobox",{name:en.hostOwnerStatements.ownerLabel});
    fireEvent.click(screen.getByRole("button",{name:en.hostOwnerStatements.previewButton}));
    await screen.findByText("booking-2");
    const bookingRegion=screen.getByRole("region",{name:en.hostOwnerStatements.bookingCandidatesTitle});
    const search=screen.getByRole("searchbox",{name:en.hostOwnerStatements.searchLoadedBookings});
    const filter=screen.getByRole("checkbox",{name:en.hostOwnerStatements.onlyBookingsToReview});
    fireEvent.change(search,{target:{value:"  HARBOR "}});
    expect(within(bookingRegion).getByText("booking-2")).toBeTruthy();
    expect(within(bookingRegion).queryByText("booking-1")).toBeNull();
    fireEvent.change(search,{target:{value:"confirmed"}});
    expect(within(bookingRegion).getByText("booking-2")).toBeTruthy();
    fireEvent.change(search,{target:{value:"booking-1"}});
    expect(within(bookingRegion).getByText("booking-1")).toBeTruthy();
    expect(within(bookingRegion).queryByText("booking-2")).toBeNull();
    fireEvent.click(filter);
    expect(within(bookingRegion).getByText("booking-1")).toBeTruthy();
    fireEvent.change(search,{target:{value:"harbor"}});
    expect(within(bookingRegion).getByText(en.hostOwnerStatements.noBookingSearchResults)).toBeTruthy();
  });

});
