# GA4GH Pedigree test files

The GA4GH Pedigree Standard in its FHIR form, read by
`frontend/src/io/ga4ghPedigree/`. The format: the GA4GH Pedigree FHIR
Implementation Guide (http://purl.org/ga4gh/pedigree-fhir-ig, source in
GA4GH-Pedigree-Standard/pedigree-fhir-ig) with relationships coded in KIN
(http://purl.org/ga4gh/kin.fhir).

- `trio.json`: the guide's own trio example (`Example-Trio.fsh`) as a
  document Bundle with RESTful references (`Patient/Mother`). People have no
  names, only resource ids; parents are KIN:003 (biological parent) with the
  child as the patient; conditions are HPO terms with no labels; affected
  status is the guide's AffectedStatus Observation. The Organization author
  is not read, and the import says so.
- `open_pedigree.json`: a family written the way Open Pedigree (aehrc 2.0)
  exports a Bundle, with invented names: `urn:uuid:` ids used as references,
  names as given and family, a link list on the Composition's entry,
  monozygotic twins (KIN:010), a child adopted in (Open Pedigree's
  `adopted` extension and KIN:022), a stillbirth as `deceasedString`
  "stillborn 30 weeks", a consanguineous couple not related on the chart
  (KIN:030), Open Pedigree's "broken partner" (KIN:048) for a couple with no
  children, an OMIM condition, an HPO term as an Observation with no code,
  a gender identity, and a cousin relationship (KIN:014), which the import
  lists as not read. Written from Open Pedigree's converter source, not
  exported by the program.
