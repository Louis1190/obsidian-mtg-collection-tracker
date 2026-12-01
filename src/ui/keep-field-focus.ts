// A press on a control that sits beside a text field must not take the focus out of that field when the click then redraws it: on a touch screen the
// blur starts to put the keyboard away, and the redraw asks for it back in the same instant. On an iPad that left a black band at the bottom of
// the screen with no keyboard (2026-11-30, after removing a filter chip). Cancelling `mousedown` keeps the focus where it is; the click still
// comes, and a finger can still scroll the bar (a scroll fires no mouse event).
// Act on that `click`, never on `mousedown`: a redraw there replaces the control while the press is still going on, and the end of the tap lands on
// whatever came under the finger. "Clear filter" did, the new field came under it, and the iPad showed the same band (same day; cause inferred).
export function keepFieldFocusOnPress(control: HTMLElement): void {
	control.addEventListener("mousedown", (evt) => evt.preventDefault());
}
