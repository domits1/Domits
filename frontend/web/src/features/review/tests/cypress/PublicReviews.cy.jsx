import React from "react";
import { mount } from "cypress/react";
import PublicReviews from "../../PublicReviews";
import "../../styles/PublicReviews.scss";

const empty = { overall_score: null, review_count: 0, matching_count: 0, reviews: [], next_offset: null, next_cursor: null };
[1440, 768, 375].forEach((width) => {
  it(`integrates accessible review filters at ${width}px`, () => {
    cy.viewport(width, 900);
    cy.intercept("GET", "**/properties/p1/reviews?*", { body: empty }).as("reviews");
    mount(<div className="listing-details" style={{ padding: 20, fontFamily: "Arial, sans-serif" }}><PublicReviews propertyId="p1" /></div>);
    cy.wait("@reviews");
    cy.contains("No reviews found").should("be.visible");
    cy.get('[aria-label="Expand review filters"]').should("have.attr", "aria-expanded", "false").focus();
    cy.contains("Minimum rating").should("not.be.visible");
    cy.screenshot(`after-collapsed-${width}`, { scale: true });
    cy.get('[aria-label="Expand review filters"]').click();
    cy.get('[aria-label="Collapse review filters"]').should("have.attr", "aria-expanded", "true");
    cy.contains("Minimum rating").should("be.visible");
    cy.document().should((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(width));
    cy.screenshot(`after-expanded-${width}`, { scale: true });
    cy.contains("label", "Minimum rating").find("select").select("4");
    cy.contains("button", "Apply filters").click();
    cy.wait("@reviews").its("request.url").should("include", "minRating=4");
    cy.get('[aria-label="Collapse review filters"]').click();
    cy.contains("0 matching reviews").should("be.visible");
    cy.get('[aria-label="Expand review filters"]').click();
    cy.contains("label", "Minimum rating").find("select").should("have.value", "4");
  });
});
