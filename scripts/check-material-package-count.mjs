import {order} from "../lib/materialPackageCount.mjs";
import assert from "node:assert/strict";
for(const [input,expected] of [
 [["100","10","10","1"],"10"],[["0.3","0.1","0","0"],"3"],
 [["1,1","1","0","0"],"2"],[["100","30","0","9"],"0"],
 [["0","1","0","0"],"0"],[["10","0","0","0"],null],
 [["","2","0","0"],null],[["10","2","-1","0"],null],
 [["10","2","0","0.5"],null],[["10","2","0"],null]
])assert.equal(order(input),expected);
console.log("10 materials cases passed");

await import("./check-janitorial-planning-kits.mjs");
