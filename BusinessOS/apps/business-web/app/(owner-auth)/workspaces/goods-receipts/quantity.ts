// Use the ledger's eight-place decimal precision without converting through Number.
export function units(value:string) {
  const [whole,fraction=""]=value.split(".");
  return BigInt(whole+fraction.padEnd(8,"0"));
}
export function quantity(value:bigint) {
  const digits=value.toString().padStart(9,"0");
  return (digits.slice(0,-8)+"."+digits.slice(-8)).replace(/\.?0+$/,"");
}
