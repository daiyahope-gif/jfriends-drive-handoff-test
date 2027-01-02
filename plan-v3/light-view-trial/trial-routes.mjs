// Shared by the loopback server and the offline fictional-data page.
// No old direct-save paths; no external AI credential.
export const trialRoutes=service=>({
 'admin-state':d=>service.adminState(d.pattern),
 state:d=>service.state(d.pattern),
 'human-text-review':d=>service.human.directText(d),
 'human-edit-review':d=>service.human.directStructured(d),
 'handoff-context':d=>service.handoff.exportContext(d),
 'handoff-receive':d=>service.handoff.receive(d),
 'handoff-inbox':()=>service.handoff.inbox(),
 'handoff-open':d=>service.handoff.open(d),
 'import-proposal':d=>service.proposal.receive(d),
 'human-selection-review':d=>service.human.review(d),
 'undo-preview':d=>service.human.reviewUndo(d),
 'human-save':d=>service.human.save(d),
 confirm:d=>service.human.confirmIssue(d)
});
