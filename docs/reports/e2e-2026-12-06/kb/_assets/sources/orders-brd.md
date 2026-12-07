# Order Management — Business Requirements

## Background
Sales staff take orders by phone and email today. Orders are re-typed into a spreadsheet, which causes errors and delays.

## Goals
Customers must be able to place an order online without calling the sales team.
Customers must be able to cancel an order as long as it has not shipped.
The operations manager must be able to export all orders to CSV for the weekly finance review.

## Rules
Only administrators may delete an order.
An order without at least one item cannot be submitted.

## Quality
The order list must load in under two seconds for up to 10,000 orders.
