# Robin
## Product Requirements Document (PRD)


| Document information | Details |
|:---:|:---:|
| Product name | Robin |
| Chinese name | Zhigengniao (the robin) |
| Version | V0.1 |
| Product type | Personal Music Management Platform |
| Primary users | Individual users |
| Last updated | 2 December 2026 |

---

## Table of Contents

- [1. Overview](#overview)
  - [1.1 Product Background](#product-background)
  - [1.2 Problem Statement](#problem-statement)
  - [1.3 Product Name and Meaning](#product-name-and-meaning)
  - [1.4 Product Vision](#product-vision)
  - [1.5 Core Product Objectives](#core-product-objectives)
- [2. Goals for the MVP](#mvp-goals)
  - [2.1 MVP Goals](#mvp-goals-table)
  - [2.2 MVP Success Criteria](#mvp-success-criteria)
- [3. Target Users](#target-users)
  - [3.1 Primary User Group](#primary-user-group)
  - [3.2 User Needs](#user-needs)
- [4. Key Use Cases](#key-use-cases)
  - [UC-01: Manage the Personal Music Library](#uc-01-library)
  - [UC-02: Record Listening History](#uc-02-history)
  - [UC-03: Import and Merge Music Data](#uc-03-import)
  - [UC-04: Export Music Data](#uc-04-export)
  - [UC-05: Share a Playlist](#uc-05-sharing)
- [5. Functional Requirements](#functional-requirements)
  - [5.1 Music Library and Favorites](#music-library-and-favorites)
  - [5.2 Listening History](#listening-history)
  - [5.3 Music Import and Export](#music-import-and-export)
  - [5.4 Playlist Management and Sharing](#playlist-management-and-sharing)
- [6. Non-functional Requirements](#non-functional-requirements)
- [7. Potential Design and Technical Challenges](#design-and-technical-challenges)
- [8. Deliverables](#deliverables)
  - [8.1 User-facing Deliverables](#user-facing-deliverables)
  - [8.2 Technical Deliverables](#technical-deliverables)
  - [8.3 Project Delivery Evidence](#project-delivery-evidence)
- [9. In Scope and Out of Scope](#scope)
- [10. MVP Specifications](#mvp-specifications)
- [11. Future Direction](#future-direction)
  - [Personal Music Preference Analysis](#personal-music-preference-analysis)
- [12. Definition of Done](#definition-of-done)

---

<a id="overview"></a>
## 1. Overview

<a id="product-background"></a>
### 1.1 Product Background

People may keep their music collections across several music platforms, such as NetEase Cloud Music, QQ Music and Kugou Music. Their favorite songs and playlists can therefore become scattered across different services. Moving music information between platforms may also involve repeated records, inconsistent metadata or manual organization.

Listening history can be difficult to keep in one place, while playlists are often tied to the platform on which they were created. Users who want to organize their music independently need a convenient way to manage their music records without depending on one streaming service.

Robin is proposed as a personal music management platform. It focuses on organizing music information, recording listening activity, transferring music-library data and sharing playlists between Robin users.

Robin is not intended to replace music streaming platforms. It manages music metadata and playlist information rather than providing or distributing audio content.

<a id="problem-statement"></a>
### 1.2 Problem Statement

Robin aims to address the following user problems:

1. **Fragmented music collections:** Users may have saved songs across several platforms and lack one consolidated personal library.
2. **Difficult collection transfer:** Moving song or playlist information between services can require manual work. Imported records may contain duplicates or inconsistent metadata.
3. **Limited personal records:** Users may want to keep a record of songs they have listened to, independently of the history available in a particular music application.
4. **Restricted playlist sharing:** Users may want to share an organized playlist with another person who also uses Robin.

These are the problems Robin V0.1 intends to address. Their usability and technical feasibility will be evaluated through implementation and testing.

<a id="product-name-and-meaning"></a>
### 1.3 Product Name and Meaning

"Robin" is the English name of the bird known in Chinese as "Zhigengniao". The name is intended to evoke renewal, hope and the beginning of a new season.

For the product, Robin represents a personal space where users can collect music, organize their listening records and share playlists. The product name reflects the idea that music accompanies people through different moments in life.

<a id="product-vision"></a>
### 1.4 Product Vision

Provide individual users with a convenient and reliable tool to manage their personal music information across different services.

<a id="core-product-objectives"></a>
### 1.5 Core Product Objectives

Robin V0.1 has four objectives:

- Provide a personal music library with favorite-song management.
- Allow users to record and review listening history.
- Support music-library data import and export, including duplicate detection and controlled merging.
- Allow Robin users to share playlists through local export files.

---

<a id="mvp-goals"></a>
## 2. Goals for the MVP

The goal of V0.1 is to deliver a usable first release that demonstrates the four core capabilities described in this document.

<a id="mvp-goals-table"></a>
### 2.1 MVP Goals

| ID | Goal | Expected outcome |
|---|---|---|
| G-01 | Personal music management | A user can add, view, edit, delete, search and favorite music records. |
| G-02 | Listening-history management | A user can record a listening event and view saved history. |
| G-03 | Music data portability | A user can import and export supported music metadata. |
| G-04 | Safe data consolidation | Robin can identify likely duplicates, preview import results and merge records after user confirmation. |
| G-05 | Playlist sharing | A user can export a playlist for another Robin user to preview and import into a separate local library. |

<a id="mvp-success-criteria"></a>
### 2.2 MVP Success Criteria

The MVP will be considered functionally successful when:

1. A user can create and maintain a personal music library.
2. A user can mark songs as favorites and retrieve the favorite list.
3. A user can record a listening event and view the resulting history.
4. A user can sign in and import a playlist from each of the three platforms listed in [V0.1 platform coverage](#v01-platform-coverage).
5. Robin can identify duplicate or potentially matching records during import.
6. A user can export music records in a documented format.
7. A user can export a selected playlist as a Robin JSON v1 file.
8. The recipient can preview and import the file into a separate local library, preserving the playlist name, track order and repeated entries.
9. The export contains only the selected playlist and its associated track metadata. Credentials and unrelated personal records are excluded.

---

<a id="target-users"></a>
## 3. Target Users

<a id="primary-user-group"></a>
### 3.1 Primary User Group

Robin is designed for individual users rather than commercial music providers or professional music distributors.

Typical users include:

- People who collect favorite songs across different music platforms.
- Users who want to organize songs into personal collections.
- Users who want to keep their own listening records.
- Users who need to transfer or consolidate music metadata from different sources.
- Users who want to share playlists with friends who also use Robin.

<a id="user-needs"></a>
### 3.2 User Needs

| User need | Robin response |
|---|---|
| Keep songs in one place | Personal music library |
| Quickly find favorite songs | Search and favorite management |
| Remember what was listened to | Listening-history records |
| Move music information between services | Import and export |
| Avoid duplicate records | Duplicate detection and merge preview |
| Share a playlist | Export a Robin JSON file that another user can import |

---

<a id="key-use-cases"></a>
## 4. Key Use Cases

<a id="uc-01-library"></a>
### UC-01: Manage the Personal Music Library

**Actor:** Robin user  
**Precondition:** The user can access Robin.

**Main flow:**

1. The user opens the music-library function.
2. The user adds a song by entering its available metadata, or opens an existing song record.
3. Robin validates the submitted information.
4. Robin saves the record and displays the updated library.
5. The user can edit, delete, search or filter music records.
6. The user can mark or unmark a song as a favorite.

**Expected result:** The user's music records and favorite status are stored and can be retrieved later.

<a id="uc-02-history"></a>
### UC-02: Record Listening History

**Actor:** Robin user  
**Precondition:** The song exists in the user's music library.

**Main flow:**

1. The user selects a saved song.
2. The user chooses the option to record a listening event.
3. Robin creates a history record with the song reference and timestamp.
4. The user opens the listening-history function.
5. Robin displays the saved records, with recent records shown first.

**Expected result:** The listening event is stored and appears in the user's history.

**V0.1 limitation:** Listening events are recorded through an explicit user action. Robin does not automatically monitor playback in other music applications.

<a id="uc-03-import"></a>
### UC-03: Import and Merge Music Data

**Actor:** Robin user  
**Precondition:** The user has a music-data file in a format supported by Robin, or has access to an authorized platform integration.

**Main flow:**

1. The user selects the import function.
2. The user opens a supported file or signs in to a supported platform and selects an account playlist.
3. Robin reads the records and validates the available fields.
4. Robin compares imported records with the existing library.
5. Robin classifies records as new, duplicate, potentially matching or invalid.
6. Robin displays an import preview.
7. The user confirms the operation and resolves records that require manual review.
8. Robin saves the accepted records and reports the import result.

**Expected result:** Supported music metadata is added or merged without silently creating avoidable duplicates.

<a id="uc-04-export"></a>
### UC-04: Export Music Data

**Actor:** Robin user  
**Precondition:** The user has music records in Robin.

**Main flow:**

1. The user selects the export function.
2. The user chooses the records or collection to export.
3. The user selects an available export format.
4. Robin generates the export file.
5. The user saves the file for personal use or for transfer to another supported service.

**Expected result:** The user receives a file containing the selected music metadata.

<a id="uc-05-sharing"></a>
### UC-05: Share a Playlist

**Actors:** Playlist owner and recipient  
**Preconditions:** The owner has a local playlist, and the recipient has access to a separate local Robin library.

**Main flow:**

1. The owner selects a local playlist and exports it as a Robin JSON v1 file.
2. The owner sends the file to the recipient through a channel of their choice.
3. The recipient opens the file in Robin and reviews the import preview.
4. The recipient confirms the import into their own local library.

**Expected result:** The recipient has an independent local copy with the original playlist name, track order and repeated entries.

---

<a id="functional-requirements"></a>
## 5. Functional Requirements

<a id="music-library-and-favorites"></a>
### 5.1 Music Library and Favorites

| ID | Requirement | Priority |
|---|---|---|
| FR-LIB-01 | The system shall allow a user to add a music record. | Must |
| FR-LIB-02 | The system shall store available metadata, including title and artist, with optional album, genre and duration fields. | Must |
| FR-LIB-03 | The system shall display the user's music library. | Must |
| FR-LIB-04 | The system shall allow a user to view, edit and delete a music record. | Must |
| FR-LIB-05 | The system shall support searching by song title or artist. | Must |
| FR-LIB-06 | The system shall support filtering by available metadata, such as genre. | Should |
| FR-LIB-07 | The system shall allow a user to mark and unmark a song as a favorite. | Must |
| FR-LIB-08 | The system shall display the user's favorite songs. | Must |

<a id="listening-history"></a>
### 5.2 Listening History

| ID | Requirement | Priority |
|---|---|---|
| FR-HIS-01 | The system shall allow a user to record a listening event for a saved song. | Must |
| FR-HIS-02 | Each listening event shall contain a reference to the song and a timestamp. | Must |
| FR-HIS-03 | The system shall display the user's listening history. | Must |
| FR-HIS-04 | The system shall display recent listening records before older records by default. | Must |
| FR-HIS-05 | The system shall handle a listening event that references a non-existent song with a clear error. | Must |

<a id="music-import-and-export"></a>
### 5.3 Music Import and Export

| ID | Requirement | Priority |
|---|---|---|
| FR-IMP-01 | The system shall import music metadata from supported file formats or authorized platform interfaces. | Must |
| FR-IMP-02 | The system shall export selected music records or a music collection in a documented format. | Must |
| FR-IMP-03 | The system shall validate imported records before saving them. | Must |
| FR-IMP-04 | The system shall compare imported records with existing records to identify likely duplicates. | Must |
| FR-IMP-05 | The system shall provide an import preview before modifying the user's library. | Must |
| FR-IMP-06 | The system shall allow the user to confirm or cancel an import operation. | Must |
| FR-IMP-07 | The system shall identify uncertain matches for user review instead of merging them silently. | Must |
| FR-IMP-08 | The system shall report records that could not be imported and explain the reason where possible. | Must |
| FR-IMP-09 | The system should support source-specific field mapping for verified platforms. | Should |

<a id="v01-platform-coverage"></a>
#### V0.1 platform coverage

V0.1 requires playlist import from **NetEase Cloud Music**, **QQ Music** and **Kugou Music**. For each platform, the user signs in with the platform's QR code in OpenTUI, selects a playlist from the signed-in account, reviews the import preview and confirms the import into the local library.

Verify each workflow with an authorized account and a playlist that spans multiple pages. Check that the imported entries follow the source order and that missing or failed pages produce a warning in the preview before the user confirms the import.

<a id="duplicate-detection-and-merge-rules"></a>
#### Duplicate Detection and Merge Rules

Robin should use the following matching order where the relevant information is available:

1. Match by a reliable unique identifier, such as ISRC.
2. If no reliable identifier is available, compare normalized song title and artist.
3. Use album information as an additional matching signal.
4. Mark uncertain matches for manual review.

The import preview should distinguish:

- New records.
- Records that appear to be duplicates.
- Records that may be merged.
- Invalid records.
- Records requiring manual review.

The user must confirm the import before the library is modified. Conflicting metadata must not be overwritten silently.

<a id="playlist-management-and-sharing"></a>
### 5.4 Playlist Management and Sharing

| ID | Requirement | Priority |
|---|---|---|
| FR-PL-01 | The system shall allow a user to create a playlist. | Must |
| FR-PL-02 | The system shall allow a user to view, rename and delete their playlists. | Must |
| FR-PL-03 | The system shall allow a user to add saved songs to a playlist. | Must |
| FR-PL-04 | The system shall allow a user to remove songs from a playlist. | Must |
| FR-PL-05 | The system shall preserve the order of songs in a playlist. | Should |
| FR-PL-06 | The system shall export a selected local playlist as a Robin JSON v1 file. | Must |
| FR-PL-07 | The system shall let a recipient preview the file and confirm the import into a separate local library. | Must |
| FR-PL-08 | The system shall preserve the playlist name, track order and repeated entries when importing the file. | Must |
| FR-PL-10 | The exported file shall contain only the selected playlist and its associated track metadata, with credentials and unrelated personal records excluded. | Must |

---

<a id="non-functional-requirements"></a>
## 6. Non-functional Requirements

| ID | Area | Requirement |
|---|---|---|
| NFR-01 | Data integrity | Import and merge operations must preserve valid records and relationships. |
| NFR-02 | Privacy | Personal records stay on the user's device unless the user explicitly exports the selected data. |
| NFR-03 | Security | Requests to the local API must be authenticated. External playlist reads require the user's platform authorization. |
| NFR-04 | Reliability | Invalid input and failed import operations must produce controlled errors rather than an unhandled application failure. |
| NFR-05 | Persistence | Music records, playlists and listening history must remain available after the application restarts. |
| NFR-06 | Maintainability | API, business logic, persistence and CLI responsibilities should be separated. |
| NFR-07 | Usability | CLI commands, import previews and error messages should be understandable and consistent. |
| NFR-08 | Testability | Core business rules, import logic, playlist file round trips, API behavior and persistence must be testable. |
| NFR-09 | Portability | The project should build from a clean repository clone using the committed Gradle Wrapper. |

---

<a id="design-and-technical-challenges"></a>
## 7. Potential Design and Technical Challenges

The following issues should be considered during design and implementation.

| Challenge | Description | Consideration |
|---|---|---|
| Platform data compatibility | Different platforms may use different field names, identifiers and export formats. | Define a common internal music-record model and source-specific mapping rules. |
| Platform access restrictions | An official API or export mechanism may not provide every required operation. | Verify permitted access before promising direct integration. |
| Duplicate identification | Two records may describe the same song while having different metadata. | Use identifiers where available and provide manual review for uncertain matches. |
| Metadata conflicts | Imported records may contain different artist, album or title values. | Preview conflicts and require a defined merge policy. |
| Import safety | A malformed file or interrupted operation may affect the library. | Validate data before writing and report failed records. |
| Listening-history accuracy | A manually created record does not prove that audio playback occurred. | Describe V0.1 records as user-recorded listening events. |
| Playlist file privacy | The sender chooses how to deliver a playlist file. | Keep platform credentials and unrelated records out of the export. |
| Song deletion | Deleting a song may affect playlists and listening-history references. | Define and test a consistent deletion policy before implementation. |

---

<a id="deliverables"></a>
## 8. Deliverables

The V0.1 product implementation should provide the following deliverables:

<a id="user-facing-deliverables"></a>
### 8.1 User-facing Deliverables

- A CLI through which users can access the supported Robin functions.
- Personal music-library and favorite-song management.
- Listening-history recording and retrieval.
- Playlist import from all three V0.1 platforms and music metadata import and export for verified file formats.
- Duplicate detection, import preview and user-confirmed merge.
- Playlist creation, management and sharing through Robin JSON files.

<a id="technical-deliverables"></a>
### 8.2 Technical Deliverables

- Kotlin REST API implementing the agreed product requirements.
- Relational database schema and persistent storage.
- API contract documented with OpenAPI.
- Input validation and consistent error responses.
- Automated unit and integration tests for core behavior.
- Documentation describing supported import/export formats and limitations.

<a id="project-delivery-evidence"></a>
### 8.3 Project Delivery Evidence

- GitHub Issues and task assignments.
- Feature branches and reviewed Pull Requests.
- Automated build and test results.
- Versioned release artefact.
- Performance evidence required by the course.
- Final project report and demonstration.

---

<a id="scope"></a>
## 9. In Scope and Out of Scope

The following table defines the boundary of Robin V0.1.

| In Scope for V0.1 | Out of Scope for V0.1 |
|---|---|
| Personal music-library management | Online music streaming or audio playback |
| Favorite-song management | Providing or downloading pirated music |
| User-recorded listening history | Unauthorized audio ripping or redistribution |
| Playlist creation and management | Bypassing platform access controls or DRM |
| Metadata import and export through verified formats or authorized interfaces | Claiming unsupported direct integration with a music platform |
| Duplicate detection and user-confirmed merging | Automatic merging of uncertain records without user confirmation |
| Playlist sharing between Robin users through local files | Public social network, follower system or public music community |
| User-authorized sign-in for the three V0.1 platform imports | Robin account-based sharing, link revocation or collaborative real-time playlist editing |
| CLI access to the supported functions | Native mobile applications |
| Basic validation, error handling and persistent storage | Advanced music-preference analytics and recommendation features |

Robin manages music metadata and playlist information. It does not host, distribute or provide unauthorized copies of copyrighted audio.

---

<a id="mvp-specifications"></a>
## 10. MVP Specifications

The MVP can be organized into the following implementation epics.

| Epic | Area | Main implementation requirements |
|---|---|---|
| Epic 1 | Product and CLI experience | Define command structure and user flows for library, history, import/export and playlist sharing. |
| Epic 2 | Backend and persistence | Implement the Kotlin REST API, domain model, database schema and persistent storage. |
| Epic 3 | Music library and history | Implement music-record management, favorite status and listening-history operations. |
| Epic 4 | Import, export and merge | Implement authorized playlist import for all three V0.1 platforms, supported file parsing, validation, duplicate matching, import preview and export generation. |
| Epic 5 | Playlist management and sharing | Implement local playlist operations and file exchange between separate Robin libraries. |
| Epic 6 | Quality and delivery | Implement automated tests, static analysis, CI/CD, release packaging and required project evidence. |

Each epic should be divided into GitHub Issues with an owner, scope, dependencies and acceptance criteria. The detailed task allocation is maintained separately in the team's collaboration plan.

---

<a id="future-direction"></a>
## 11. Future Direction

After V0.1 is implemented and its core workflows are stable, Robin may introduce a personal music-preference analysis module.

<a id="personal-music-preference-analysis"></a>
### Personal Music Preference Analysis

This future module may use a user's favorites and listening history to summarize:

- Most frequently listened-to songs and artists.
- Most common music genres.
- Listening frequency over a selected period.
- Changes in personal music preferences over time.

This capability is reserved for a future version and is **not part of the V0.1 MVP**.

Any future expansion should be based on user needs, available data and the results of testing the initial release.

---


<a id="definition-of-done"></a>
## 12. Definition of Done

A V0.1 requirement is considered complete when:

- Its acceptance criteria are satisfied.
- The implementation follows the agreed API and data model.
- Invalid input and permission failures are handled.
- Relevant automated tests pass.
- Documentation is updated where necessary.
- The change is submitted through a Pull Request and reviewed by another team member.
- Required CI checks pass before the change is merged into the protected `main` branch.

The Robin V0.1 release is ready when the in-scope product workflows have been implemented and verified, the required technical deliverables are available, and the team can demonstrate the complete application workflow. Release verification includes all three [platform import workflows](#v01-platform-coverage) and the [playlist file exchange](#uc-05-sharing).

---

**Document:** Robin Product Requirements Document  
**Version:** V0.1  
