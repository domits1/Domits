import React from "react";
import {act,fireEvent,render,screen} from "@testing-library/react";
import {MemoryRouter} from "react-router-dom";
import {LanguageContext} from "../../../../context/LanguageContext";
import {getFinancialSourceData,listOwners,listOwnerStatementDrafts,getOwnerStatementDraft,createOwnerStatementDraft} from "../services/ownerService";
import HostOwnerStatements from "./HostOwnerStatements";

jest.mock("../services/ownerService",()=>({getFinancialSourceData:jest.fn(),listOwners:jest.fn(),listOwnerStatementDrafts:jest.fn(),getOwnerStatementDraft:jest.fn(),createOwnerStatementDraft:jest.fn()}));

const owner={
  id:"owner-1",
  first_name:"Anna",
  last_name:"de Vries",
  company_name:null,
  email:"anna@example.com",
  status:"active",
  properties:[{property_id:"property-1",property_title:"Canal House",ownership_basis_points:10000}]
};

const preview={
  owner:{id:"owner-1",owner_type:"individual",status:"active"},
  reportingWindow:{startInclusiveMs:Date.UTC(2026,11,1),endExclusiveMs:Date.UTC(2027,0,1)},
  ownershipAssignments:[{ownerId:"owner-1",propertyId:"property-1",propertyTitle:"Canal House",ownershipBasisPoints:10000,effectiveFromMs:Date.UTC(2026,0,1),effectiveToMs:null}],
  bookingCandidates:[{bookingId:"booking-1",propertyId:"property-1",propertyTitle:"Canal House",bookingType:"direct",status:"checked_out",arrivalDateMs:Date.UTC(2026,11,10),departureDateMs:Date.UTC(2026,11,12),rawTotalPrice:"125.00",rawTotalPriceMinor:"12500",currency:"EUR"}],
  invoiceSnapshots:[],
  pagination:{limit:100,offset:0,returned:1,hasMore:false,nextOffset:null},
  dataQuality:{
    missingCurrencyBookingIds:[],
    missingChannexCurrencyBookingIds:[],
    missingMinorUnitAmountBookingIds:[],
    limitationCodes:["accounting_period_attribution_unapproved","stripe_settlement_data_unavailable"],
    limitations:["Accounting period attribution is unresolved."],
    sourceReadiness:{
      calculationEnabled:false,
      bookings:[{bookingId:"booking-1",amountAndCurrencyStatus:"complete",blockers:[],refundReviewRequired:false}],
      invoices:[],
      summary:{bookingCount:1,bookingsWithCompleteAmountAndCurrency:1,bookingsWithBlockers:0,bookingsRequiringRefundReview:0,invoiceCount:0,invoicesWithMissingSnapshotFields:0}
    }
  }
};

const renderPage=(language="en")=>render(
  <LanguageContext.Provider value={{language,setLanguage:jest.fn()}}>
    <MemoryRouter initialEntries={["/owners/statements"]}>
      <HostOwnerStatements/>
    </MemoryRouter>
  </LanguageContext.Provider>
);

const goToStepFour=async()=>{
  fireEvent.click(await screen.findByRole("button",{name:"Create statement"}));
  await screen.findByRole("heading",{name:"Create statement"});
  fireEvent.click(screen.getByRole("button",{name:"Continue to rules"}));
  fireEvent.click(screen.getByRole("button",{name:"Preview source data"}));
  await screen.findByText("booking-1");
  fireEvent.click(screen.getByRole("button",{name:"Check draft readiness"}));
};

const makeSavedDraft=(id="4f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b",description="Accommodation revenue")=>({
  id,
  ownerId:"owner-1",
  propertyIds:["property-1"],
  period:{startMs:Date.UTC(2026,11,1),endMs:Date.UTC(2027,0,1)},
  currency:"EUR",
  status:"draft",
  snapshot:{
    fractionDigits:2,
    lines:[{lineId:"booking-1:income",source:{type:"invoice",id:"invoice-1"},description,kind:"income",amountMinorUnits:"12500"}],
    totals:{grossOwnerEarningsMinorUnits:"12500",confirmedRefundsMinorUnits:"0",preliminaryOwnerEarningsMinorUnits:"12500"},
    warnings:[]
  },
  created:true
});

beforeEach(()=>{
  jest.clearAllMocks();
  listOwners.mockResolvedValue([owner]);
  getFinancialSourceData.mockResolvedValue(preview);
  listOwnerStatementDrafts.mockResolvedValue([]);
  getOwnerStatementDraft.mockResolvedValue(null);
  createOwnerStatementDraft.mockResolvedValue({snapshots:[],created:false});
});

describe("Owner Statements Figma workflow",()=>{
  test("shows the reporting overview without fabricating financial totals",async()=>{
    renderPage();
    expect(await screen.findByRole("heading",{name:"Owner Statements"})).toBeTruthy();
    expect(screen.getByText("Reservation revenue")).toBeTruthy();
    expect(screen.getAllByText("Owner earnings").length).toBeGreaterThan(1);
    expect(screen.getByText(/Overview totals for commissions, fees, taxes and payments are not available yet/)).toBeTruthy();
    expect(screen.getByText("No generated statements yet")).toBeTruthy();
    expect(getFinancialSourceData).not.toHaveBeenCalled();
  });

  test("generates a preliminary draft and shows the saved snapshot",async()=>{
    const saved={
      id:"4f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b",
      ownerId:"owner-1",
      propertyIds:["property-1"],
      period:{startMs:Date.UTC(2026,11,1),endMs:Date.UTC(2027,0,1)},
      currency:"EUR",
      status:"draft",
      snapshot:{
        fractionDigits:2,
        lines:[{lineId:"booking-1:income",source:{type:"invoice",id:"invoice-1"},description:"Accommodation revenue",kind:"income",amountMinorUnits:"12500"}],
        totals:{grossOwnerEarningsMinorUnits:"12500",confirmedRefundsMinorUnits:"0",preliminaryOwnerEarningsMinorUnits:"12500"},
        warnings:[{code:"commission_not_applied",message:"Manager commission not included."}]
      },
      created:true
    };
    createOwnerStatementDraft.mockResolvedValueOnce({snapshots:[saved],created:true});
    getOwnerStatementDraft.mockResolvedValueOnce(saved);
    renderPage();
    fireEvent.click(await screen.findByRole("button",{name:"Create statement"}));
    await screen.findByRole("heading",{name:"Create statement"});
    fireEvent.click(screen.getByRole("button",{name:"Continue to rules"}));
    fireEvent.click(screen.getByRole("button",{name:"Preview source data"}));
    expect(await screen.findByText("booking-1")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button",{name:"Check draft readiness"}));
    fireEvent.click(screen.getByRole("button",{name:"Generate preliminary draft"}));
    expect(await screen.findByText("Draft saved")).toBeTruthy();
    expect(createOwnerStatementDraft).toHaveBeenCalledWith(expect.objectContaining({
      ownerId:"owner-1",
      periodStartMs:expect.any(Number),
      periodEndMs:expect.any(Number),
      idempotencyKey:expect.any(String)
    }));
    expect(await screen.findByRole("button",{name:/Open statement · EUR/})).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:/Open statement · EUR/}));
    expect(await screen.findByRole("heading",{name:"Saved statement draft"})).toBeTruthy();
    expect(screen.getByText("Manager commission not included.")).toBeTruthy();
  });

  test("loads saved snapshots into the statements overview",async()=>{
    listOwnerStatementDrafts.mockResolvedValueOnce([{
      id:"4f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b",
      ownerId:"owner-1",propertyIds:["property-1"],period:{startMs:Date.UTC(2026,11,1),endMs:Date.UTC(2027,0,1)},
      currency:"EUR",status:"draft",snapshot:{fractionDigits:2,totals:{preliminaryOwnerEarningsMinorUnits:"12500"}}
    }]);
    renderPage();
    expect(await screen.findByRole("button",{name:"4f2b8c1e"})).toBeTruthy();
    expect(listOwnerStatementDrafts).toHaveBeenCalledWith({limit:100,offset:0});
  });

  test.each([
    ["a missing API URL",new Error("REACT_APP_PROPERTY_OWNERS_API_URL is not set. Add the property-owners API URL to the environment."),"REACT_APP_PROPERTY_OWNERS_API_URL is not set."],
    ["a network failure",new TypeError("Failed to fetch"),"Failed to fetch"],
    ["a server response",Object.assign(new Error("Something went wrong, please contact support."),{status:500,serverMessage:"Something went wrong, please contact support."}),"Something went wrong, please contact support."],
    ["an unexpected response shape",new Error("Invalid owners response."),"Invalid owners response."],
  ])("shows the actual reason when loading owners fails because of %s",async(_label,error,message)=>{
    listOwners.mockRejectedValue(error);
    renderPage();
    expect((await screen.findByRole("alert")).textContent).toContain(message);
  });

  test.each([
    [401,"Your session has ended. Please sign in again."],
    [403,"Only hosts can manage owners."],
  ])("shows the translated access error for HTTP %s without offering Retry",async(status,message)=>{
    listOwners.mockRejectedValue(Object.assign(new Error("raw error"),{status}));
    renderPage();
    expect((await screen.findByRole("alert")).textContent).toContain(message);
    expect(screen.queryByRole("button",{name:"Retry"})).toBeNull();
  });

  test("shows translated loading copy and does not show the empty state while saved statements are loading",async()=>{
    let resolveList;
    listOwnerStatementDrafts.mockReturnValueOnce(new Promise((resolve)=>{resolveList=resolve;}));
    renderPage();

    expect(await screen.findByText("Loading saved statements…")).toBeTruthy();
    expect(screen.queryByText("No generated statements yet")).toBeNull();

    await act(async()=>{
      resolveList([]);
    });
    expect(await screen.findByText("No generated statements yet")).toBeTruthy();
  });

  test("shows an error when listing saved drafts fails",async()=>{
    listOwnerStatementDrafts.mockRejectedValueOnce(new Error("statement list failed"));
    renderPage();

    expect(await screen.findByText("statement list failed")).toBeTruthy();
  });

  test("loads saved statements beyond the first 100 records",async()=>{
    const firstPage=Array.from({length:100},(_,index)=>makeSavedDraft("id"+String(index).padStart(6,"0")));
    listOwnerStatementDrafts.mockResolvedValueOnce(firstPage).mockResolvedValueOnce([makeSavedDraft("id000100","Second page draft")]);
    renderPage();

    expect(await screen.findByRole("button",{name:"id000000"})).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Load more statements"}));

    expect(await screen.findByRole("button",{name:"id000100"})).toBeTruthy();
    expect(listOwnerStatementDrafts).toHaveBeenNthCalledWith(2,{limit:100,offset:100});
  });

  test("ignores an older saved-statement list response after a newer request succeeds",async()=>{
    let resolveOldList;
    const oldList=new Promise((resolve)=>{resolveOldList=resolve;});
    const saved=makeSavedDraft();
    listOwnerStatementDrafts.mockReturnValueOnce(oldList).mockResolvedValueOnce([saved]);
    createOwnerStatementDraft.mockResolvedValueOnce({snapshots:[saved],created:true});
    renderPage();

    await goToStepFour();
    fireEvent.click(screen.getByRole("button",{name:"Generate preliminary draft"}));
    expect(await screen.findByText("Draft saved")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Return to source preview"}));
    fireEvent.click(screen.getByRole("button",{name:"Back"}));
    fireEvent.click(screen.getByRole("button",{name:"Back"}));
    fireEvent.click(screen.getByRole("button",{name:"Back"}));
    expect(await screen.findByRole("button",{name:"4f2b8c1e"})).toBeTruthy();

    await act(async()=>{
      resolveOldList([]);
      await oldList;
    });
    expect(screen.getByRole("button",{name:"4f2b8c1e"})).toBeTruthy();
  });

  test("shows an error when draft generation fails",async()=>{
    createOwnerStatementDraft.mockRejectedValueOnce(new Error("draft generation failed"));
    renderPage();

    await goToStepFour();
    fireEvent.click(screen.getByRole("button",{name:"Generate preliminary draft"}));

    expect(await screen.findByText("draft generation failed")).toBeTruthy();
  });

  test("shows loading and error feedback when opening a saved draft from step four",async()=>{
    const saved=makeSavedDraft();
    createOwnerStatementDraft.mockResolvedValueOnce({snapshots:[saved],created:true});
    let rejectOpen;
    getOwnerStatementDraft.mockReturnValueOnce(new Promise((_resolve,reject)=>{rejectOpen=reject;}));
    renderPage();

    await goToStepFour();
    fireEvent.click(screen.getByRole("button",{name:"Generate preliminary draft"}));
    fireEvent.click(await screen.findByRole("button",{name:/Open statement · EUR/}));

    expect(await screen.findByText("Loading saved statement…")).toBeTruthy();
    await act(async()=>{
      rejectOpen(new Error("snapshot open failed"));
    });
    expect(await screen.findByText("snapshot open failed")).toBeTruthy();
  });

  test("clears a saved draft when the owner or reporting period changes",async()=>{
    listOwners.mockResolvedValueOnce([owner,{...owner,id:"owner-2",first_name:"Omar",last_name:"Jansen"}]);
    const saved=makeSavedDraft();
    createOwnerStatementDraft.mockResolvedValueOnce({snapshots:[saved],created:true});
    renderPage();

    await goToStepFour();
    fireEvent.click(screen.getByRole("button",{name:"Generate preliminary draft"}));
    expect(await screen.findByText("Draft saved")).toBeTruthy();

    fireEvent.click(screen.getByRole("button",{name:"Return to source preview"}));
    fireEvent.click(screen.getByRole("button",{name:"Back"}));
    fireEvent.click(screen.getByRole("button",{name:"Back"}));
    fireEvent.change(screen.getByRole("combobox",{name:"Owner"}),{target:{value:"owner-2"}});
    fireEvent.change(screen.getByLabelText("Start date"),{target:{value:"2026-11-01"}});
    fireEvent.click(screen.getByRole("button",{name:"Continue to rules"}));
    fireEvent.click(screen.getByRole("button",{name:"Preview source data"}));
    await screen.findByText("booking-1");
    fireEvent.click(screen.getByRole("button",{name:"Check draft readiness"}));

    expect(screen.queryByText("Draft saved")).toBeNull();
    expect(screen.getByRole("button",{name:"Generate preliminary draft"}).disabled).toBe(false);
  });

  test("ignores a draft-generation response after the selected owner changes",async()=>{
    listOwners.mockResolvedValueOnce([owner,{...owner,id:"owner-2",first_name:"Omar",last_name:"Jansen"}]);
    let resolveCreate;
    const pendingCreate=new Promise((resolve)=>{resolveCreate=resolve;});
    createOwnerStatementDraft.mockReturnValueOnce(pendingCreate);
    renderPage();

    await goToStepFour();
    fireEvent.click(screen.getByRole("button",{name:"Generate preliminary draft"}));
    expect(await screen.findByRole("button",{name:"Generating…"})).toBeTruthy();

    fireEvent.click(screen.getByRole("button",{name:"Return to source preview"}));
    fireEvent.click(screen.getByRole("button",{name:"Back"}));
    fireEvent.click(screen.getByRole("button",{name:"Back"}));
    fireEvent.change(screen.getByRole("combobox",{name:"Owner"}),{target:{value:"owner-2"}});
    fireEvent.click(screen.getByRole("button",{name:"Continue to rules"}));
    fireEvent.click(screen.getByRole("button",{name:"Preview source data"}));
    await screen.findByText("booking-1");
    fireEvent.click(screen.getByRole("button",{name:"Check draft readiness"}));

    await act(async()=>{
      resolveCreate({snapshots:[makeSavedDraft()],created:true});
      await pendingCreate;
    });
    expect(screen.queryByText("Draft saved")).toBeNull();
    expect(screen.getByRole("button",{name:"Generate preliminary draft"}).disabled).toBe(false);
  });

  test("uses the Dutch copy when the dashboard language is Dutch",async()=>{
    renderPage("nl");
    expect(await screen.findByRole("heading",{name:"Eigenaarsoverzichten"})).toBeTruthy();
    expect(screen.getByRole("button",{name:"Overzicht maken"})).toBeTruthy();
  });
});
