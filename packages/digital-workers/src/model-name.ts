/** What no name of a model has, but what changes the address of a request. This includes encoded forms. */
const CHANGES_ADDRESS = /(^|[/:])\s*\.{1,2}\s*($|[/:])|[\\?#%]|\p{Cc}/u

/** Gives back the name of a model, or throws if it could change the address of a request */
export function checkModelName(model: string): string {
  // An object could give another text later. One real name in the model list has a tab at its end.
  if (typeof model !== 'string' || CHANGES_ADDRESS.test(model.trim())) {
    throw new Error(
      `${JSON.stringify(model)} is not the name of a model, so no request was sent. ` +
        'A name cannot have the parts . or .., a control character, or one of \\ ? # %.'
    )
  }
  return model
}
