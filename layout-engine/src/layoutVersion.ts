/**
 * The version of the layout's output. Raise it with any change to the engine
 * that moves anyone, so a layout kept from an earlier version (the editor
 * saves the layout of a large pedigree with it) is not used for a pedigree
 * this version would draw differently. A change that leaves every layout bit
 * for bit the same (a faster solver giving the same numbers) leaves it.
 */
export const LAYOUT_VERSION = 1;
