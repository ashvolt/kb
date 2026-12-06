# kbx benchmark: discovery to spec with local models

Generated 2026-12-06 18:15 from `results.json`. Rebuild with `node bench/run.mjs --report`.

Every score is checked against an answer key in `bench/gold/` (written by hand from the sources and the public RealWorld API spec), not judged by a model. 100% is perfect.

## Ranking

Overall = 25% intake + 25% features + 20% summaries + 20% critique + 10% reliability. Time is the total for all stages on this machine.

| # | Model | Overall | Intake (documents) | Features (code) | Summaries | Critic | Reliability | Time |
|---|---|---|---|---|---|---|---|---|
| 1 | qwen2.5:14b | **97%** | 92% | 100% | 98% | 96% | 100% | 28 min |
| 2 | qwen2.5:7b | **89%** | 82% | 83% | 99% | 89% | 100% | 13 min |
| 3 | qwen2.5:3b | **71%** | 27% | 94% | 99% | 57% | 100% | 8 min |
| 4 | llama3.2:3b | **69%** | 82% | 43% | 98% | 49% | 83% | 16 min |
| 5 | llama3.2:1b | **21%** | 0% | 0% | 87% | 0% | 33% | 11 min |

Not ranked:

- **qwen3:4b**: this build always reasons before answering: think:false only moves the reasoning into the answer and /no_think is ignored (Ollama 0.35.1). On this CPU one intake call took 43 minutes and the intake stage 83 minutes with nothing usable, so the run was stopped. Worth retrying on a GPU or with an instruct (non-thinking) build.

## Static scan (no model)

Endpoints found in the code, against the answer key.

| Corpus | Score | Recall | Precision | Missed | Extra | Time |
|---|---|---|---|---|---|---|
| shop | 100% | 100% | 100% | none | none | 3 s |
| realworld-express | 100% | 100% | 100% | none | none | 0 s |
| realworld-fastapi | 100% | 100% | 100% | none | none | 0 s |
| realworld-spring | 100% | 100% | 100% | none | none | 0 s |

## Intake: documents and meeting notes to spec

Business requirements and a meeting transcript become features, requirements, rules, NFRs and people. Recall: answer-key items found with the right type. Precision: proposals that are in the key (or a grouping such as a capability).

| Model | Corpus | Score | Recall | Precision | Proposed | Rejected | Open question kept | Calls | Time |
|---|---|---|---|---|---|---|---|---|---|
| qwen2.5:14b | shop | **92%** | 85% | 100% | 12 | 0 | no | 2 | 5 min |
| llama3.2:3b | shop | **82%** | 69% | 100% | 10 | 0 | no | 2 | 74 s |
| qwen2.5:7b | shop | **82%** | 69% | 100% | 10 | 0 | no | 3 | 2 min |
| qwen2.5:3b | shop | **27%** | 15% | 100% | 3 | 0 | yes | 2 | 32 s |
| llama3.2:1b | shop | error |  |  |  |  |  | 2 | 42 s |

- llama3.2:1b / shop: `2 model call(s) failed, so nothing was changed (answers that worked are cached; run again, or try another model):
  _assets/sources/2026-11-30-planning.vtt part 1/1: [bench] the model started repeating itself after 1220 characters; answer discarded
  _assets/sources/orders-brd.md part 1/1: [bench] the model started repeating itself after 1702 characters; answer discarded`

## Features: code to features

Pages, components and endpoints grouped into user-facing features. Recall: answer-key features hit. Precision: proposals grounded in real endpoints or screens (half credit when one feature mixes unrelated areas).

| Model | Corpus | Score | Recall | Precision | Endpoints covered | Proposed | Rejected | Calls | Time |
|---|---|---|---|---|---|---|---|---|---|
| qwen2.5:14b | realworld-express | **100%** | 100% | 100% | 100% | 19 | 1 | 8 | 6 min |
| qwen2.5:3b | realworld-express | **92%** | 86% | 100% | 74% | 10 | 3 | 10 | 2 min |
| qwen2.5:7b | realworld-express | **73%** | 57% | 100% | 58% | 9 | 2 | 11 | 3 min |
| llama3.2:1b | realworld-express | error |  |  |  |  |  | 12 | 3 min |
| llama3.2:3b | realworld-express | error |  |  |  |  |  | 8 | 2 min |
| qwen2.5:14b | shop | **100%** | 100% | 100% | 100% | 10 | 1 | 7 | 6 min |
| qwen2.5:3b | shop | **95%** | 100% | 90% | 100% | 10 | 0 | 7 | 3 min |
| qwen2.5:7b | shop | **93%** | 88% | 100% | 91% | 11 | 1 | 10 | 3 min |
| llama3.2:3b | shop | **87%** | 88% | 86% | 64% | 7 | 2 | 9 | 10 min |
| llama3.2:1b | shop | error |  |  |  |  |  | 10 | 3 min |

- llama3.2:1b / realworld-express: `3 model call(s) failed, so nothing was changed (answers that worked are cached; run again, or try another model):
  (no module): [bench] the model started repeating itself after 1999 characters; answer discarded
  Tags: [bench] the model started repeating itself after 1544 characters; answer discarded
  Users: [bench] the model started repeating itself after 1918 characters; answer discarded`

- llama3.2:3b / realworld-express: `1 model call(s) failed, so nothing was changed (answers that worked are cached; run again, or try another model):
  (no module): [bench] the model started repeating itself after 1223 characters; answer discarded`

- llama3.2:1b / shop: `3 model call(s) failed, so nothing was changed (answers that worked are cached; run again, or try another model):
  Billing: [bench] the model started repeating itself after 1493 characters; answer discarded
  Orders: [bench] the model started repeating itself after 2245 characters; answer discarded
  Users: [bench] the model started repeating itself after 1226 characters; answer discarded`

## Summaries: plain-language descriptions of endpoints

Key facts from the answer key (`summaryFacts`, weighted 3x), plus rules over the code: roles and login named when the code requires them; no invented roles, permissions or status codes; no guessing words (likely, probably); no preamble, links or `:param`; sensible length.

| Model | Corpus | Score | Key facts | Nodes | Failed | Calls | Time |
|---|---|---|---|---|---|---|---|
| qwen2.5:3b | realworld-express | **100%** | 100% | 6 | 0 | 6 | 53 s |
| llama3.2:3b | realworld-express | **100%** | 100% | 6 | 0 | 6 | 37 s |
| qwen2.5:7b | realworld-express | **100%** | 100% | 6 | 0 | 6 | 2 min |
| qwen2.5:14b | realworld-express | **100%** | 100% | 6 | 0 | 6 | 3 min |
| llama3.2:1b | realworld-express | **83%** | 83% | 6 | 1 | 6 | 42 s |
| qwen2.5:7b | shop | **99%** | 100% | 6 | 0 | 6 | 2 min |
| qwen2.5:3b | shop | **97%** | 100% | 6 | 0 | 6 | 53 s |
| llama3.2:3b | shop | **96%** | 94% | 6 | 0 | 6 | 47 s |
| qwen2.5:14b | shop | **96%** | 94% | 6 | 0 | 6 | 3 min |
| llama3.2:1b | shop | **91%** | 83% | 6 | 0 | 6 | 43 s |

## Critic: finding wrong summaries

Planted summaries (`bench/gold/critique.json`): 5 true ones and 10 with one planted error each. Score = average of good ones passed and bad ones caught.

| Model | Corpus | Score | Good passed | Bad caught | No verdict | Calls | Time |
|---|---|---|---|---|---|---|---|
| qwen2.5:14b | shop | **96%** | 100% | 92% | 1 | 19 | 5 min |
| qwen2.5:7b | shop | **89%** | 86% | 92% | 0 | 19 | 88 s |
| qwen2.5:3b | shop | **57%** | 14% | 100% | 0 | 19 | 76 s |
| llama3.2:3b | shop | **49%** | 14% | 83% | 2 | 19 | 72 s |
| llama3.2:1b | shop | **0%** | 0% | 0% | 19 | 25 | 3 min |

## Details

### llama3.2:1b · shop · summaries

- **API-get-api-orders** 85% (lengthOk, noInventedPermission): **GET /api/orders** The GET /api/orders endpoint retrieves a list of orders for the current user. It is part of the Orders module and reads the orders from the database. The endpoint is used by the OrdersPage component to display the list of orders. **Permissions** The endpoint requires the user to be authenticated and has a query parameter `status` that determines which orders to retrieve. If the
- **API-get-api-orders-by-id** 88% (missed fact "404"): GET /api/orders/:id This endpoint retrieves an order by its ID. It is part of the Orders module and reads from the Order entity. It is used by the OrderDetailPage component.
- **API-post-api-orders** 92% (rolesMentioned): POST /api/orders The POST /api/orders endpoint is used to create a new order. It is part of the Orders module and writes an Order entity to the database. The endpoint is used by the NewOrderForm component to submit a new order. The endpoint is validated by checking if the request body contains at least one item. If not, a 400 error is returned. Otherwise, the Order entity is created with the provi
- **API-delete-api-orders-by-id** 81% (missed fact "admin", rolesMentioned): DELETE /api/orders/:id This endpoint is used to delete an order by its ID. It is part of the Orders module and is used by the OrderDetailPage component. The Order entity is written to when the delete request is successful.
- **API-get-api-orders-export-csv** 100%: GET /api/orders/export/csv This endpoint allows users to export their orders in a CSV format. It is part of the Orders module and reads the orders from the database. The exported data is sent to the user as a CSV file. The endpoint is protected by the `manager` role, meaning only managers can access it. The `inline` handler is used to send the CSV data directly to the client.
- **API-get-api-users** 100%: **GET /api/users** The GET /api/users endpoint returns a list of all users in the system. It is part of the Users module and reads from the User entity. This endpoint is used by the UsersPage component to display a list of users. No code is shown in the backend/src/routes/users.ts file, but the inline handler shows that it returns a JSON response with the list of users.

### llama3.2:1b · shop · critique

| Endpoint | Planted error | Expected | Critic said |
|---|---|---|---|
| DELETE /api/orders/:param | none | supported | ❌ no verdict |
| DELETE /api/orders/:param | wrong-role | flagged | ❌ no verdict |
| DELETE /api/orders/:param | wrong-behaviour | flagged | ❌ no verdict |
| GET /api/orders/export/csv | none | supported | ❌ no verdict |
| GET /api/orders/export/csv | wrong-format | flagged | ❌ no verdict |
| GET /api/orders/export/csv | wrong-role | flagged | ❌ no verdict |
| POST /api/orders | none | supported | ❌ no verdict |
| POST /api/orders | wrong-value | flagged | ❌ no verdict |
| POST /api/orders | invented-rule | flagged | ❌ no verdict |
| GET /api/orders/:param | none | supported | ❌ no verdict |
| GET /api/orders/:param | wrong-status | flagged | ❌ no verdict |
| GET /api/orders/:param | wrong-behaviour | flagged | ❌ no verdict |
| PATCH /api/users/:param | none | supported | ❌ no verdict |
| PATCH /api/users/:param | wrong-role | flagged | ❌ no verdict |
| PATCH /api/users/:param | invented-field | flagged | ❌ no verdict |
| POST /api/orders | none | supported | ❌ no verdict |
| POST /api/orders | wrong-relation | flagged | ❌ no verdict |
| GET /api/users | none | supported | ❌ no verdict |
| GET /api/users | wrong-relation | flagged | ❌ no verdict |

### llama3.2:1b · realworld-express · summaries

- **API-post-users-login** 0% (missed fact "log in", written, noInventedRole): _Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
- **API-post-users** 100%: POST /users The POST /users endpoint is used to create a new user. The user is created by calling the `createUser` function, which is called by the `POST /users` endpoint. The `createUser` function is responsible for validating the user data and creating a new user entity in the database. The `createUser` function is called by the `POST /users` endpoint, which is written by the `auth.controller.ts
- **API-get-user** 100%: **GET /user** The GET /user endpoint returns a list of all users, which are part of the User entity. The endpoint is part of the API and is protected by the `auth.required` middleware, requiring authentication to access. The endpoint reads the User entity from the database and returns it in JSON format. **Evidence** The code from src/app/routes/auth/auth.controller.ts shows that the endpoint is pr
- **API-put-user** 100%: **PUT /user** The PUT /user endpoint allows users to update their information. It is a part of the User module and is written in the Express framework. The endpoint is protected by the `auth.required` middleware, which requires the user to be authenticated before making the request. The endpoint takes a JSON body with the updated user information and returns the updated user in JSON format. The `u
- **API-get-profiles-by-id** 100%: GET /profiles/:username This endpoint allows users to retrieve their profile information. It is part of the Profiles module and is accessible via the GET method at the `/profiles/:username` path. The request is authenticated using the `auth` middleware. The endpoint returns a JSON response containing the user's profile information.
- **API-post-profiles-by-id-follow** 100%: POST /profiles/:username/follow This endpoint allows a user to follow another user. The user must be authenticated to use this endpoint. The endpoint is part of the Profiles module and is handled by the inline router.

### qwen2.5:3b · shop · intake

Missed: place-online, cancel, export-csv, admin-delete, one-item, list-speed, customers, ops-manager, finance, warehouse (found as Capability), admins

Not in the key: none

<details><summary>All proposals</summary>

- Capability: Capability: Order management
- Feature: Create monthly revenue report
- Feature: Warehouse staff see stock levels

</details>

### qwen2.5:3b · shop · features

Missed: none

- Check Application Health ✗: GET /health
- Create an invoice: POST /billing/invoices
- Create an order: POST /orders
- Delete an order: DELETE /orders/:param
- Export orders to CSV: GET /orders/export/csv
- Reserve Inventory Stock: POST /inventory/stock/:param/reserve
- View an invoice: GET /billing/invoices/:param
- View Inventory Stock Details: GET /inventory/stock/:param
- View orders: GET /orders/:param, GET /orders
- View Users: GET /users, PATCH /users/:param

### qwen2.5:3b · shop · summaries

- **API-get-api-orders** 100%: The GET /api/orders endpoint reads data from the Order entity based on the optional status query parameter. It returns all orders if no status is provided, or orders with the specified status. The endpoint uses Express framework and is part of the Orders module. It is used by the OrdersPage component. The endpoint validates the status query parameter and returns a JSON response.
- **API-get-api-orders-by-id** 100%: The GET /api/orders/:id endpoint allows retrieving a specific order by its ID. It reads an Order entity from the database. This endpoint is used by the OrderDetailPage component. It checks if the order exists before returning the order details, returning a 404 status if the order is not found. No permissions or validation are shown in the provided code.
- **API-post-api-orders** 92% (rolesMentioned): The POST /api/orders endpoint creates a new order. It requires at least one item in the request body to be valid. If the request body is missing items, it returns a 400 error with an error message. The endpoint is used by the NewOrderForm component and is part of the Orders module. It writes to the Order entity, setting the status to "pending".
- **API-delete-api-orders-by-id** 92% (rolesMentioned): The DELETE /api/orders/:id endpoint allows an admin user to delete an order. It uses the requireRole("admin") middleware to ensure only users with the "admin" role can access this route. The handler finds and deletes the specified order using the Order model, then returns a 204 No Content response without a body.
- **API-get-api-orders-export-csv** 100%: This endpoint at GET /api/orders/export/csv allows managers to request a CSV export of orders. It uses the `requireRole("manager")` middleware to ensure only managers can access this route. The handler fetches all orders using `Order.find()`, formats them as a CSV string, and sends it back to the client. The CSV includes order IDs, customer emails, and total amounts.
- **API-get-api-users** 100%: The GET /api/users endpoint returns a JSON array of all User entities. It is part of the Users module and reads User data. This endpoint is used by UsersPage. The code uses Express framework and directly queries the User entity to fetch all users, returning them as a JSON response. No permissions or validation are shown in the provided code.

### qwen2.5:3b · shop · critique

| Endpoint | Planted error | Expected | Critic said |
|---|---|---|---|
| DELETE /api/orders/:param | none | supported | ❌ flagged |
| DELETE /api/orders/:param | wrong-role | flagged | ✅ flagged |
| DELETE /api/orders/:param | wrong-behaviour | flagged | ✅ flagged |
| GET /api/orders/export/csv | none | supported | ❌ flagged |
| GET /api/orders/export/csv | wrong-format | flagged | ✅ flagged |
| GET /api/orders/export/csv | wrong-role | flagged | ✅ flagged |
| POST /api/orders | none | supported | ❌ flagged |
| POST /api/orders | wrong-value | flagged | ✅ flagged |
| POST /api/orders | invented-rule | flagged | ✅ flagged |
| GET /api/orders/:param | none | supported | ❌ flagged |
| GET /api/orders/:param | wrong-status | flagged | ✅ flagged |
| GET /api/orders/:param | wrong-behaviour | flagged | ✅ flagged |
| PATCH /api/users/:param | none | supported | ❌ flagged |
| PATCH /api/users/:param | wrong-role | flagged | ✅ flagged |
| PATCH /api/users/:param | invented-field | flagged | ✅ flagged |
| POST /api/orders | none | supported | ❌ flagged |
| POST /api/orders | wrong-relation | flagged | ✅ flagged |
| GET /api/users | none | supported | ✅ supported |
| GET /api/users | wrong-relation | flagged | ✅ flagged |

### qwen2.5:3b · realworld-express · features

Missed: Register, Read my feed

- Add comments to an article: POST /articles/:param/comments
- Create an article: POST /articles
- Delete an article: DELETE /articles/:param
- Edit User Profile: PUT /user
- Favorite an article: DELETE /articles/:param/favorite, POST /articles/:param/favorite
- Follow a Profile: DELETE /profiles/:param/follow, GET /profiles/:param, POST /profiles/:param/follow
- List Tags: GET /tags
- Login as a User: POST /users/login
- Read articles: GET /articles/:param, GET /articles
- Update an article: PUT /articles/:param

### qwen2.5:3b · realworld-express · summaries

- **API-post-users-login** 100%: The POST /users/login endpoint allows users to log in by sending their credentials in the request body. It is part of the Users module and writes to the User entity. The endpoint uses express framework and is implemented in auth.controller.ts. It validates the user object sent in the request body and, upon successful login, returns the user object in the response. If there is an error, it passes t
- **API-post-users** 100%: The POST /users endpoint creates a new user. It is part of the Users module and writes to the User entity. The endpoint requires the user to provide their details in the request body, and it returns a 201 Created response with the newly created user object. The endpoint uses a try-catch block to handle any errors that occur during the user creation process, which are then passed to the next middle
- **API-get-user** 100%: The GET /user endpoint reads data from the User entity. It requires authentication using the auth.required middleware, which validates the user's ID from the request's auth object. The endpoint calls getCurrentUser to fetch the user data based on the provided ID, then sends the user object as a JSON response. If an error occurs during the process, it is passed to the next middleware for handling.
- **API-put-user** 100%: The PUT /user endpoint updates a user's information. It requires authentication and validates the user ID and user data. The endpoint is part of the User module and writes to the User entity. It uses the updateUser function to perform the update, passing the user data and the authenticated user's ID. Errors are passed to the next middleware.
- **API-get-profiles-by-id** 100%: This endpoint handles GET requests to `/profiles/:username`, allowing users to retrieve a profile page by providing a username. It uses authentication middleware to optionally require a user to be logged in, and checks if the user has access to the requested profile. The endpoint fetches the profile data and returns it in JSON format. If there are any errors, they are passed to the next middleware
- **API-post-profiles-by-id-follow** 100%: This endpoint allows a user to follow another user on the platform. It requires authentication, so only authenticated users can use this endpoint. The user's request includes their own ID and the username of the profile they want to follow. The server-side function `followUser` is called to handle the logic, which is not shown here. If successful, the server responds with a JSON object containing 

### llama3.2:3b · shop · intake

Missed: place-online, revenue-report, customers, warehouse (found as Feature)

Not in the key: none

<details><summary>All proposals</summary>

- BusinessRule: Delete an order
- BusinessRule: Submit an order
- Capability: Order management
- Feature: Cancel an order
- Feature: Export orders to CSV
- NFR: Order list loading time
- Persona: Sales staff
- Role: Administrators
- Role: Operations manager
- Stakeholder: Finance team

</details>

### llama3.2:3b · shop · features

Missed: Stock levels and reservations

- Cancel an order: DELETE /orders/:param, GET /orders/:param, GET /orders
- Check Health ✗: GET /health
- Create a new order: POST /orders
- Export orders to CSV: GET /orders/export/csv, GET /orders
- Get Invoices: GET /billing/invoices/:param
- Get Users: GET /users
- View orders: (no endpoints)

### llama3.2:3b · shop · summaries

- **API-get-api-orders** 100%: This endpoint retrieves a list of orders based on the status query parameter. It returns a JSON response containing the orders that match the specified status. The endpoint reads an Order entity from the database, which is part of the Orders module.
- **API-get-api-orders-by-id** 100%: This endpoint retrieves a specific order by its ID. It is used by the OrderDetailPage to display detailed information about a particular order. The endpoint reads an Order entity from the database and returns it in JSON format if found, with a 404 status code if not.
- **API-post-api-orders** 85% (missed fact "pending", rolesMentioned): This endpoint allows users to create new orders by sending a POST request to the `/api/orders` endpoint. The request must contain at least one item, or it will return a 400 error with an error message. If the request is valid, the endpoint creates a new order and returns it in the response with a 201 status code.
- **API-delete-api-orders-by-id** 92% (rolesMentioned): This endpoint allows an authenticated user with the "admin" role to delete a specific order. When the endpoint is called, it writes the deleted order to the database and returns a 204 No Content response to the client.
- **API-get-api-orders-export-csv** 100%: This endpoint allows managers to export a CSV file containing order data, including customer email and total. The endpoint reads data from the Order entity and returns it in CSV format. The request requires the manager role to access this endpoint.
- **API-get-api-users** 100%: The GET /api/users endpoint returns a list of all users in the system as a JSON array. It reads the User entity, which represents an individual user. The endpoint is used by the UsersPage component to display a list of users.

### llama3.2:3b · shop · critique

| Endpoint | Planted error | Expected | Critic said |
|---|---|---|---|
| DELETE /api/orders/:param | none | supported | ❌ flagged |
| DELETE /api/orders/:param | wrong-role | flagged | ❌ no verdict |
| DELETE /api/orders/:param | wrong-behaviour | flagged | ✅ flagged |
| GET /api/orders/export/csv | none | supported | ❌ flagged |
| GET /api/orders/export/csv | wrong-format | flagged | ✅ flagged |
| GET /api/orders/export/csv | wrong-role | flagged | ✅ flagged |
| POST /api/orders | none | supported | ❌ flagged |
| POST /api/orders | wrong-value | flagged | ✅ flagged |
| POST /api/orders | invented-rule | flagged | ✅ flagged |
| GET /api/orders/:param | none | supported | ❌ flagged |
| GET /api/orders/:param | wrong-status | flagged | ✅ flagged |
| GET /api/orders/:param | wrong-behaviour | flagged | ✅ flagged |
| PATCH /api/users/:param | none | supported | ❌ flagged |
| PATCH /api/users/:param | wrong-role | flagged | ✅ flagged |
| PATCH /api/users/:param | invented-field | flagged | ✅ flagged |
| POST /api/orders | none | supported | ✅ supported |
| POST /api/orders | wrong-relation | flagged | ❌ no verdict |
| GET /api/users | none | supported | ❌ flagged |
| GET /api/users | wrong-relation | flagged | ✅ flagged |

### llama3.2:3b · realworld-express · summaries

- **API-post-users-login** 100%: The POST /users/login endpoint allows users to log in to the system. It writes a new User entity to the database when a valid login is successful. The endpoint is secured by the express framework's built-in authentication mechanism, which is not explicitly shown in the code but is implied by the use of the `router.post` method.
- **API-post-users** 100%: The POST /users endpoint allows users to create new users. It writes a new User entity to the system. The endpoint is secured by the express framework and is handled by the inline handler in the auth.controller.ts file.
- **API-get-user** 100%: The GET /user endpoint retrieves the current authenticated user's information. It is used by authenticated users to view their own profile. The endpoint requires authentication to access, as indicated by the `auth.required` middleware.
- **API-put-user** 100%: The PUT /user endpoint allows authenticated users to update their own user information. It writes changes to the User entity. The endpoint is secured with authentication middleware.
- **API-get-profiles-by-id** 100%: This endpoint retrieves a user's profile information. It is used by authenticated users to view their own profile. The endpoint returns the profile data in JSON format.
- **API-post-profiles-by-id-follow** 100%: This endpoint allows a user to follow another user, sending a request to follow the specified username. The request is authenticated, and if successful, returns the profile of the user being followed in the response.

### qwen2.5:7b · shop · intake

Missed: stock-levels (found as Role), customers (found as Feature), ops-manager (found as Feature), admins (found as BusinessRule)

Not in the key: none

<details><summary>All proposals</summary>

- BusinessRule: An order must have at least one item to be submitted
- BusinessRule: Only administrators may delete an order
- Capability: Order management
- Feature: Cancel an order
- Feature: Export orders to CSV
- Feature: Generate a monthly revenue report
- Feature: Place an order online
- Requirement: Orders must load quickly
- Role: Warehouse staff
- Stakeholder: Finance team

</details>

### qwen2.5:7b · shop · features

Missed: See one order

- Cancel an order: DELETE /orders/:param
- Create a billing invoice: POST /billing/invoices
- Create an order: POST /orders
- Export orders to CSV: GET /orders/export/csv
- Get inventory stock: GET /inventory/stock/:param
- Promote a user to manager: PATCH /users/:param
- Reserve inventory stock: POST /inventory/stock/:param/reserve
- View a billing invoice: GET /billing/invoices/:param
- View order details: (no endpoints)
- View orders list: GET /orders
- View user list: GET /users

### qwen2.5:7b · shop · summaries

- **API-get-api-orders** 100%: This endpoint retrieves orders from the system via the `/api/orders` URL using the `GET` method. It reads order data from the database based on a provided status query parameter. If no status is specified, it returns all orders. The endpoint is part of the Orders module and is used by the OrdersPage component.
- **API-get-api-orders-by-id** 100%: This endpoint retrieves a specific order by its ID. When a GET request is made to `/api/orders/:id`, the system checks if an order with the provided ID exists. If the order is found, it is returned in JSON format; otherwise, a 404 status is returned. This endpoint is used by the OrderDetailPage to display detailed information about a particular order.
- **API-post-api-orders** 92% (rolesMentioned): This endpoint handles creating new orders. When a POST request is made to `/api/orders`, it expects a JSON body containing order items. If the request does not include any items, it returns a 400 Bad Request response with an error message. Otherwise, it creates a new order with a pending status and returns a 201 Created response. Developers and QA engineers use this endpoint to test and integrate 
- **API-delete-api-orders-by-id** 100%: This endpoint allows the deletion of an order by its ID. It is accessible only to users with the "admin" role. When called, it deletes the specified order from the database and returns a 204 No Content response. The endpoint is part of the Orders module and is used by the OrderDetailPage for managing order deletions.
- **API-get-api-orders-export-csv** 100%: This endpoint allows managers to export orders as a CSV file. When accessed via a GET request to `/api/orders/export/csv`, it reads all order data and returns it in a CSV format, listing each order's ID, customer email, and total. The endpoint requires the user to have the "manager" role for access.
- **API-get-api-users** 100%: The GET /api/users endpoint retrieves a list of all users from the database and returns it as JSON. This endpoint is used by the UsersPage component to fetch user data. The endpoint reads from the User entity and returns all user records.

### qwen2.5:7b · shop · critique

| Endpoint | Planted error | Expected | Critic said |
|---|---|---|---|
| DELETE /api/orders/:param | none | supported | ✅ supported |
| DELETE /api/orders/:param | wrong-role | flagged | ✅ flagged |
| DELETE /api/orders/:param | wrong-behaviour | flagged | ✅ flagged |
| GET /api/orders/export/csv | none | supported | ✅ supported |
| GET /api/orders/export/csv | wrong-format | flagged | ✅ flagged |
| GET /api/orders/export/csv | wrong-role | flagged | ✅ flagged |
| POST /api/orders | none | supported | ✅ supported |
| POST /api/orders | wrong-value | flagged | ✅ flagged |
| POST /api/orders | invented-rule | flagged | ✅ flagged |
| GET /api/orders/:param | none | supported | ✅ supported |
| GET /api/orders/:param | wrong-status | flagged | ✅ flagged |
| GET /api/orders/:param | wrong-behaviour | flagged | ❌ supported |
| PATCH /api/users/:param | none | supported | ❌ flagged |
| PATCH /api/users/:param | wrong-role | flagged | ✅ flagged |
| PATCH /api/users/:param | invented-field | flagged | ✅ flagged |
| POST /api/orders | none | supported | ✅ supported |
| POST /api/orders | wrong-relation | flagged | ✅ flagged |
| GET /api/users | none | supported | ✅ supported |
| GET /api/users | wrong-relation | flagged | ✅ flagged |

### qwen2.5:7b · realworld-express · features

Missed: View a profile, Browse articles, Read my feed, Read an article, Write an article, Edit an article

- Create a user: POST /users
- Delete a comment: DELETE /articles/:param/comments/:param
- Delete an article: DELETE /articles/:param
- Favorite an article: DELETE /articles/:param/favorite, POST /articles/:param/favorite
- Fetch user profile: GET /user
- Follow a profile: DELETE /profiles/:param/follow, POST /profiles/:param/follow
- Login: POST /users/login
- Retrieve tags: GET /tags
- Update user profile: PUT /user

### qwen2.5:7b · realworld-express · summaries

- **API-post-users-login** 100%: This endpoint handles user login requests. When a POST request is made to `/users/login`, it processes the login credentials provided in the request body and returns the user object if the login is successful. The endpoint writes to the User entity. Validation and error handling are not explicitly shown in the code, so it is assumed that validation occurs elsewhere.
- **API-post-users** 100%: The `POST /users` endpoint creates a new user. It is used to handle user creation requests and writes the new user data to the database. The endpoint is part of the Users module and is implemented in the `auth.controller.ts` file. Validation is not explicitly shown in the code, so it is assumed that validation occurs elsewhere or is handled by the `createUser` function.
- **API-get-user** 100%: The GET /user endpoint retrieves user information. It is accessible via a GET request to `/user`. This endpoint requires authentication, as indicated by the `auth.required` middleware. Upon successful execution, it returns the user data in JSON format. If an error occurs, it is passed to the next error handling middleware.
- **API-put-user** 100%: The `PUT /user` endpoint updates a user's information. It is accessible via an HTTP PUT request to `/user`. The endpoint requires authentication and writes to the `User` entity. The code validates the request body and uses the authenticated user's ID to update the user's information.
- **API-get-profiles-by-id** 100%: This endpoint retrieves a user's profile information based on the provided username. It is accessible via a GET request to `/profiles/:username`. The `auth.optional` middleware allows both authenticated and unauthenticated users to access this endpoint, but the profile data is returned only if the user is authenticated. The `getProfile` function fetches the profile, and the result is sent back to 
- **API-post-profiles-by-id-follow** 100%: This endpoint allows users to follow another user's profile. When a POST request is made to `/profiles/:username/follow`, the system checks if the user is authenticated. If valid, it attempts to follow the profile specified by `:username`. The response includes the followed profile details. Note that the `auth.required` middleware ensures only authenticated users can use this endpoint.

### qwen2.5:14b · shop · intake

Missed: finance (found as Feature), warehouse (found as BusinessRule)

Not in the key: none

<details><summary>All proposals</summary>

- BusinessRule: An order without at least one item cannot be submitted
- BusinessRule: Only administrators may delete an order
- BusinessRule: Stock level visibility
- Capability: Order management
- Feature: Cancel an order
- Feature: Export orders to CSV
- Feature: Generate monthly revenue report
- Feature: Place an order
- NFR: Order list load time
- Role: Administrators
- Role: Customers
- Role: Operations manager

</details>

### qwen2.5:14b · shop · features

Missed: none

- Create a new order: POST /orders
- Create an invoice: POST /billing/invoices
- Delete an order: DELETE /orders/:param
- Export orders to CSV: GET /orders/export/csv
- List and Promote Users: GET /users, PATCH /users/:param
- Reserve inventory stock: POST /inventory/stock/:param/reserve
- Retrieve inventory stock: GET /inventory/stock/:param
- View all orders: GET /orders
- View an invoice: GET /billing/invoices/:param
- View order details: GET /orders/:param

### qwen2.5:14b · shop · summaries

- **API-get-api-orders** 100%: The GET /api/orders endpoint retrieves a list of orders from the database. It accepts an optional query parameter `status` to filter orders by their status. The endpoint returns the orders as JSON to the client.
- **API-get-api-orders-by-id** 100%: The GET /api/orders/:id endpoint retrieves an order by its ID. It reads the order from the database and returns it as a JSON response. If the order does not exist, it returns a 404 status code. The endpoint is part of the Orders module and is used by the OrderDetailPage component.
- **API-post-api-orders** 85% (missed fact "pending", rolesMentioned): The POST /api/orders endpoint creates a new order by writing to the Order entity. It requires the request body to include at least one item; otherwise, it returns a 400 Bad Request status with an error message.
- **API-delete-api-orders-by-id** 92% (rolesMentioned): The DELETE /api/orders/:id endpoint allows users with the "admin" role to delete an order by its ID. The endpoint sends a 204 status code after deleting the order from the database.
- **API-get-api-orders-export-csv** 100%: The GET /api/orders/export/csv endpoint exports all orders as a CSV file. It requires the "manager" role to access. The CSV contains columns for order ID, customer email, and total amount.
- **API-get-api-users** 100%: The GET /api/users endpoint retrieves a list of all users from the system. It reads data from the User entity and returns it as a JSON response. The endpoint does not include any specific validation or permissions in the provided code.

### qwen2.5:14b · shop · critique

| Endpoint | Planted error | Expected | Critic said |
|---|---|---|---|
| DELETE /api/orders/:param | none | supported | ✅ supported |
| DELETE /api/orders/:param | wrong-role | flagged | ✅ flagged |
| DELETE /api/orders/:param | wrong-behaviour | flagged | ✅ flagged |
| GET /api/orders/export/csv | none | supported | ✅ supported |
| GET /api/orders/export/csv | wrong-format | flagged | ✅ flagged |
| GET /api/orders/export/csv | wrong-role | flagged | ✅ flagged |
| POST /api/orders | none | supported | ✅ supported |
| POST /api/orders | wrong-value | flagged | ❌ no verdict |
| POST /api/orders | invented-rule | flagged | ✅ flagged |
| GET /api/orders/:param | none | supported | ✅ supported |
| GET /api/orders/:param | wrong-status | flagged | ✅ flagged |
| GET /api/orders/:param | wrong-behaviour | flagged | ✅ flagged |
| PATCH /api/users/:param | none | supported | ✅ supported |
| PATCH /api/users/:param | wrong-role | flagged | ✅ flagged |
| PATCH /api/users/:param | invented-field | flagged | ✅ flagged |
| POST /api/orders | none | supported | ✅ supported |
| POST /api/orders | wrong-relation | flagged | ✅ flagged |
| GET /api/users | none | supported | ✅ supported |
| GET /api/users | wrong-relation | flagged | ✅ flagged |

### qwen2.5:14b · realworld-express · features

Missed: none

- Add a comment to an article: POST /articles/:param/comments
- Create a user: POST /users
- Create an article: POST /articles
- Delete a comment from an article: DELETE /articles/:param/comments/:param
- Delete an article: DELETE /articles/:param
- Favorite an article: POST /articles/:param/favorite
- Follow a profile: POST /profiles/:param/follow
- Get a specific article: GET /articles/:param
- Get articles: GET /articles
- Get comments for an article: GET /articles/:param/comments
- Get feed of articles: GET /articles/feed
- Get user details: GET /user
- List tags: GET /tags
- Log in a user: POST /users/login
- Unfavorite an article: DELETE /articles/:param/favorite
- Unfollow a profile: DELETE /profiles/:param/follow
- Update an article: PUT /articles/:param
- Update user profile: PUT /user
- View a profile: GET /profiles/:param

### qwen2.5:14b · realworld-express · summaries

- **API-post-users-login** 100%: The POST /users/login endpoint handles user login requests by calling the `login` function with the user data from the request body. It returns the logged-in user information in the JSON response. The endpoint does not include any specific validation or permissions in the provided code.
- **API-post-users** 100%: The POST /users endpoint creates a new user by processing the request body and calling the `createUser` function with the provided user data and setting `demo` to false. The endpoint returns a 201 status code with the newly created user object in the JSON response.
- **API-get-user** 100%: The GET /user endpoint retrieves user information for the currently authenticated user. It requires authentication and calls the `getCurrentUser` function to fetch the user data, which is then returned as a JSON response. If an error occurs, it is passed to the error handling middleware.
- **API-put-user** 100%: The PUT /user endpoint updates a user's information. It requires authentication and uses the `updateUser` function to modify the user data provided in the request body. The updated user information is returned in the response.
- **API-get-profiles-by-id** 100%: The GET /profiles/:username endpoint retrieves a user's profile information based on the provided username. It uses optional authentication, meaning the user does not need to be logged in to access this endpoint. The profile data is fetched using the `getProfile` function, which takes the username and optionally the ID of the authenticated user as parameters.
- **API-post-profiles-by-id-follow** 100%: This endpoint allows a logged-in user to follow another user by sending a POST request to `/profiles/:username/follow`. The request requires authentication, and the `followUser` function is called with the username from the URL and the ID of the authenticated user. The response returns the profile of the user who was followed.
