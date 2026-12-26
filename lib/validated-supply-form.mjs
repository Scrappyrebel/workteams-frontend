// Quantities and unit costs in migration 003 are NUMERIC. Preserve
// legitimate fractions, optional cost, and explicit zero; never silently
// overwrite stock with a malformed or missing number.
import {restockQuantity} from "./validated-restock-request.mjs";
export function nonnegativeSupplyNumber(value) {
  if (typeof value!=="string"&&typeof value!=="number") return null;
  if (/^(?:0+(?:\.0+)?|\.0+)$/.test(String(value).trim())) return 0;
  return restockQuantity(value);
}
const textFields=["name","category","unit","notes","vendor","sku","location_id"];
export function supplyFormPayload(form,companyId,{editing=null,original=null,locations=[],locationsState="loading"}={}) {
  if (!companyId||!form||!textFields.every(k=>typeof form[k]==="string")||!form.name.trim()) return null;
  if (editing&&(!original||original.id!==editing||original.company_id!==companyId||
      nonnegativeSupplyNumber(original.quantity_on_hand)===null)) return null;
  // Only a positively verified location may be newly assigned or cleared.
  // An unchanged saved location needs no new lookup, including during a
  // temporary location read failure; never guess or overwrite its identity.
  const existing=original?.location_id||"";
  if (form.location_id!==existing) {
    if (locationsState!=="ready") return null;
    if (form.location_id&&!locations.some(l=>l.id===form.location_id)) return null;
  }
  const quantity=nonnegativeSupplyNumber(form.quantity_on_hand),reorder=nonnegativeSupplyNumber(form.reorder_level);
  const cost=form.cost_per_unit===""?null:nonnegativeSupplyNumber(form.cost_per_unit);
  if (quantity===null||reorder===null||form.cost_per_unit!==""&&cost===null) return null;
  return {company_id:companyId,name:form.name.trim(),category:form.category.trim()||null,
    quantity_on_hand:quantity,unit:form.unit.trim()||"units",reorder_level:reorder,
    cost_per_unit:cost,notes:form.notes.trim()||null};
}
