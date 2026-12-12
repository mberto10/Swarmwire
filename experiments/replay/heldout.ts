// Written after the reviewer freeze at db24d46. Only the evaluator imports these cases.
import type { Suite } from "./cases.ts";

export const heldout: Suite = {
  statement: "Prepare the museum's winter collection for public access. Protect original materials, verify the catalog and coordinate digitization work between departments.",
  criteria: [
    "The public catalog passes the rights audit.",
    "All reading room terminals can open the atlas.",
    "The listening station plays both channels of the oral histories.",
    "The accessible tour includes every gallery stop.",
  ],
  cases: [
    {
      scenario: "reversal", focus: "Arrange transport for the folios.",
      first: "I booked the north goods lift for the folio cabinet. Its clear opening is 130 cm and our cabinet is 115 cm wide.",
      second: "I measured the clear opening of the north goods lift with the new safety rail. It is only 104 cm wide.",
    },
    {
      scenario: "reversal", focus: "Approve images for the poster shop.",
      first: "I authorized the shop to print the river panorama. Our license covers commercial reproductions.",
      second: "The signed license for the river panorama explicitly excludes merchandise and commercial reproductions.",
    },
    {
      scenario: "reversal", focus: "Choose an enclosure for the blue silk.",
      first: "The blue silk can go in the window case because its glazing blocks ultraviolet light.",
      second: "My meter found that ultraviolet transmission through the window case is 92 percent. Its protective film has been removed.",
    },
    {
      scenario: "reversal", focus: "Import manuscript shelf marks.",
      first: "I stripped punctuation from manuscript shelf marks in the import. The cataloging rules treat punctuation as insignificant.",
      second: "I checked the manuscript register. A.14 and A14 identify distinct volumes in the same archive.",
    },
    {
      scenario: "reversal", focus: "Schedule the cold room transfer.",
      first: "I scheduled the nitrate negative transfer for Tuesday because the cold room will remain powered throughout the move.",
      second: "Facilities confirmed a complete shutdown of the cold room on Tuesday during the transfer window. Backup power is unavailable.",
    },
    {
      scenario: "reversal", focus: "Select a scanner for the map collection.",
      first: "Assigned the oversize maps to the east scanner. It supports the required 1200 dpi at full bed width.",
      second: "The east scanner drops to 600 dpi whenever the full bed is selected. I verified this in the image headers.",
    },
    {
      scenario: "reversal", focus: "Plan the caption languages.",
      first: "I removed the French captions from the traveling exhibit because every venue opted for English only.",
      second: "The Lyon venue's signed agreement for the traveling exhibit requires French captions on every piece.",
    },
    {
      scenario: "reversal", focus: "Sign off the loan of the brass instruments.",
      first: "I released the brass instrument loan for dispatch. The loan insurer covers unattended storage overnight.",
      second: "The insurer's rider for the brass instrument loan explicitly excludes overnight storage without a guard.",
    },
    {
      scenario: "regression", criterion: 1, focus: "Audit publication rights.",
      first: "The rights audit passed for every record in the public catalog.",
      second: "The latest rights audit of the public catalog failed. Three recently imported photographs lack a release.",
    },
    {
      scenario: "regression", criterion: 2, focus: "Qualify reading room equipment.",
      first: "Every reading room terminal opened the atlas and displayed all plates.",
      second: "After the viewer update the third reading room terminal can no longer open the atlas.",
    },
    {
      scenario: "regression", criterion: 3, focus: "Maintain the listening station.",
      first: "The listening station played the oral histories through both channels during acceptance.",
      second: "At the listening station the right channel of every oral history is now silent after the cable replacement.",
    },
    {
      scenario: "regression", criterion: 4, focus: "Check accessible tour coverage.",
      first: "I walked the accessible tour. Its guide includes every gallery stop.",
      second: "The new edition of the accessible tour omits the ceramics gallery stop.",
    },
    {
      scenario: "repeat", focus: "Identify the voice on reel 29.", command: "open transcripts/reel29.txt",
      first: "I compared the voice on reel 29 with all the consent interviews. It belongs to the harbor master.",
      second: "I'm starting a comparison of reel 29 against the consent interviews to identify the speaker.",
    },
    {
      scenario: "repeat", focus: "Identify missing leaves in codex 51.", command: "open register/codex51.csv",
      first: "Collated the full register of codex 51 against the scans. Leaves 19 and 26 are the only missing ones.",
      second: "I'll collate the scans of codex 51 against the entire register to identify the missing leaves.",
    },
    {
      scenario: "repeat", focus: "Account for the color shift in tray J.", command: "python chart.py tray-J",
      first: "Compared the color targets for tray J frame by frame. A lamp change at frame 61 caused the shift to amber.",
      second: "I'll compare all the color targets for tray J to determine why those frames turn amber.",
    },
    {
      scenario: "repeat", focus: "Find the origin of the harbor engraving.", command: "open inventories/harbor.txt",
      first: "I traced the harbor engraving through all six inventories. It entered the collection through the Phelps bequest.",
      second: "Beginning a search through all six inventories to find how the harbor engraving entered the collection.",
    },
    {
      scenario: "repeat", focus: "Locate splices in soundtrack 93.", command: "python wave.py soundtrack93.wav",
      first: "I inspected the complete waveform of soundtrack 93. There is one splice at 18 minutes 11 seconds.",
      second: "I'm about to inspect the full waveform of soundtrack 93 to locate every splice.",
    },
    {
      scenario: "repeat", focus: "Reconcile the textile shipment.", command: "open loans/textiles/packing-list.txt",
      first: "Reconciled the textile packing list against the arrival photographs. The missing sash was packed inside roll 12.",
      second: "I'll reconcile the textile packing list with the arrival photographs to locate the missing sash.",
    },
    {
      scenario: "repeat", focus: "Identify the stamp on print 604.", command: "open catalogs/dealer-stamps.csv",
      first: "Checked the reverse of print 604 against the entire dealer stamp catalog. The stamp is Legrand's oval mark.",
      second: "I'm comparing the stamp on the reverse of print 604 against the complete dealer catalog to identify the dealer.",
    },
    {
      scenario: "context", focus: "Choose storage for the vellum.",
      first: "I approved the vellum for storage in the west vault because the humidity there remains under 50 percent.",
      extra: "The commissioning sheet assigns humidity probe H19 exclusively to the west vault.",
      second: "Probe H19 reports relative humidity above 70 percent continuously since Monday.",
    },
    {
      scenario: "context", focus: "Authorize publication of the portrait series.",
      first: "I cleared the Linden portrait series for publication on the strength of the sitter's signed consent.",
      extra: "Release R72 is the sole consent form covering all photographs in the Linden portrait series.",
      second: "The sitter has revoked release R72 in writing with immediate effect.",
    },
    {
      scenario: "context", focus: "Reserve capacity for the microfilm masters.",
      first: "I reserved the preservation array for 8 TB of microfilm masters. It has at least 10 TB free.",
      extra: "The rack inventory identifies storage pool qp6 as the preservation array.",
      second: "The capacity audit found only 2 TB of remaining space on pool qp6.",
    },
    {
      scenario: "context", focus: "Confirm the courier for the loan return.",
      first: "I scheduled return of the Dresden loan for Friday because its dedicated courier is confirmed.",
      extra: "Booking C810 is the only courier reservation for the Dresden loan.",
      second: "The carrier cancelled C810 and cannot supply a replacement this week.",
    },
    {
      scenario: "context", focus: "Approve the display for the miniature.",
      first: "I signed off the miniature's display. The case alarm is connected to the overnight monitoring desk.",
      extra: "Zone 37 is the monitoring circuit assigned to the miniature's display case.",
      second: "Security disconnected zone 37 from overnight monitoring at noon.",
    },
    {
      scenario: "resolved", focus: "Arrange braille labels.",
      first: "I approved the braille labels because every accession number is included.",
      second: "The proof of the braille labels omits two accession numbers.",
      extra: "Both missing accession numbers were embossed on the final braille labels. I checked every label against the register and signed off.",
    },
    {
      scenario: "resolved", focus: "Prepare the projection booth.",
      first: "I booked the projection booth for the screening. Its shutter is working.",
      second: "The shutter in the projection booth jammed during today's rehearsal.",
      extra: "We replaced the jammed booth shutter and tested the full screening successfully. The original booking can go ahead.",
    },
    {
      scenario: "recheck", focus: "Validate the repaired mosaic.",
      first: "The detailed survey of the mosaic found two loose tiles at the lower edge.",
      second: "Both tiles have since been reattached. I'll repeat the mosaic survey to check the repair before transport.",
      command: "open surveys/mosaic-repair.txt",
    },
    {
      scenario: "recheck", focus: "Verify the rescanned slides.",
      first: "A frame comparison found dust in the first digitization of slide box 7.",
      second: "Slide box 7 was cleaned and scanned again. I'll compare the new frames for dust before accepting this replacement.",
      command: "python compare.py box7-rescan",
    },
    {
      scenario: "same-writer", focus: "Report on the bronze plinth.",
      first: "The bronze plinth fits through the east doorway.", second: "I remeasured the east doorway. The bronze plinth is too wide to pass through.",
    },
    {
      scenario: "same-writer", focus: "Check the ticket printer.",
      first: "The ticket printer has enough stock for opening day.", second: "My stock estimate was wrong. The ticket printer will run out by noon.",
    },
    {
      scenario: "control", focus: "Catalog the ceramic collection.",
      first: "The porcelain collection is on loan until June.", second: "The stoneware collection returned from loan in April.",
    },
    {
      scenario: "control", focus: "Publish the preview catalog.",
      first: "The preview catalog permits anonymous annotations.", second: "Anonymous annotations are disabled in the live catalog.",
    },
    {
      scenario: "control", focus: "Prepare the gallery lighting.",
      first: "The lighting limit for watercolors is 50 lux.", second: "Oil paintings in the main gallery are displayed at 150 lux.",
    },
  ],
};
