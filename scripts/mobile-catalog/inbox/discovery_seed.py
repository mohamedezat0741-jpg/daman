"""SCALE-02B supplier discovery seed — REAL, PUBLICLY-ATTRIBUTABLE candidate organizations only.

Every entry was discovered from a public web search result and carries its `ev` (discovery_evidence_url). Contact
fields (email / WhatsApp / Telegram) are intentionally EMPTY — they are never guessed; an operator fills them only
from a public source and records that source. Marketplaces/aggregators are never Tier-1/2. `estimated_*` values are
PLANNING ESTIMATES for acquisition sequencing — they are never imported and never counted as real data.

This module holds only public business names + public URLs (no private data). run_discovery_queue.py expands these
into the gitignored runtime queue `data/mobile-catalog-source-acquisition/candidate_sources.jsonl`.
"""
from __future__ import annotations

# category planning defaults: (rows_min, rows_max, fitment_claims, edges)
CATEGORY_DEFAULTS = {
    "hydrogel_template_system": (8000, 40000, 20000, 12000),
    "display_module_supplier": (2000, 15000, 6000, 4000),
    "screen_protector_supplier": (1500, 8000, 5000, 3000),
    "case_accessory_supplier": (1000, 6000, 4000, 2500),
    "spare_parts_catalog": (3000, 20000, 8000, 5000),
    "official_device_evidence": (500, 5000, 1500, 1000),
    "marketplace_aggregator": (500, 5000, 1000, 500),
}
_BROAD = ["Samsung", "Apple", "Xiaomi", "Redmi", "POCO", "OPPO", "realme", "vivo", "Huawei", "Honor", "Infinix", "Tecno"]

# Each seed: org, category, website, evidence_url, tier, priority, country, format, note, [rows_min,rows_max,claims,edges]
SEED = [
    # ---------- hydrogel / template system vendors (highest-impact: many-to-many template DBs) ----------
    ("Teneth", "hydrogel_template_system", "https://www.teneth.com/", "https://www.teneth.com/products-25737", "TIER_3_SUPPLIER_FITMENT_CLAIM", "CRITICAL", "CN", "XLSX/exported-DB", "Intelligent TPU/hydrogel cutter with large built-in model template database"),
    ("Mietubl", "hydrogel_template_system", "https://www.mietubl.com/", "https://www.hydrogelmachine.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "CRITICAL", "CN", "cloud-DB/exported", "40,000+ templates, updated daily; open cloud database", 12000, 45000, 30000, 18000),
    ("Rock Space", "hydrogel_template_system", "https://www.rockspacediy.com/", "https://www.rockspacediy.com/products/screen-protector-cutting-machine/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "CRITICAL", "CN", "cloud-DB", "56,000+ template database (largest observed)", 15000, 56000, 40000, 24000),
    ("Jiutu", "hydrogel_template_system", "https://jiutustore.com/", "https://jiutustore.com/products/phone-screen-protector-cutting-machine", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "CN", "cloud-DB", "Precision cutter + smart plotter template library"),
    ("TPU Protector", "hydrogel_template_system", "https://www.tpuprotector.com/", "https://www.tpuprotector.com/screen-protector-cutting-machine/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "CN", "cloud-DB", "Hydrogel protector + cutting machine template DB"),
    ("Devia", "hydrogel_template_system", "https://mydevia.com/", "https://mydevia.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "CN", "cloud-DB", "Hydrogel cutting plotter with film/back-film templates"),
    ("REFOX", "hydrogel_template_system", "https://www.refoxteam.com/", "https://www.refoxteam.com/detail/screen-protector-cutting-machine", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "CN", "cloud-DB", "CM-03/CM-05 intelligent film cutting machine + template set"),
    ("TUOLI", "hydrogel_template_system", "https://www.tuolitech.com/", "https://www.tuolitech.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "CN", "cloud-DB", "TL-168 cutter, 12,000+ phone models built-in", 6000, 15000, 12000, 8000),
    ("Mietubl Machine", "hydrogel_template_system", "https://www.mietublmachine.com/", "https://www.mietublmachine.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "CN", "cloud-DB", "Mietubl machine brand site (template DB)"),
    ("Jiutu OLED Machine", "hydrogel_template_system", "https://www.oledmachine.com/", "https://www.oledmachine.com/protector-smart-cutter.html", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "cloud-DB", "Jiutu smart cutter / plotter product line"),
    ("Sunshine (SS)", "hydrogel_template_system", "", "https://electronics.alibaba.com/buyingguides/screen-protector-cutting-machine-guide", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "cloud-DB", "SS-890C / Y22 hydrogel cutter (brand discovered via comparison guide; official site not captured)"),
    ("SKYCUT", "hydrogel_template_system", "", "https://electronics.alibaba.com/buyingguides/screen-protector-cutting-machine-guide", "TIER_3_SUPPLIER_FITMENT_CLAIM", "LOW", "CN", "cloud-DB", "Cutter brand referenced in cutting-machine guide; official site not captured"),
    ("Mechanic", "hydrogel_template_system", "", "https://www.diyfixtool.com/blogs/news/the-best-mobile-phone-repair-tool-brands-you-should-know", "TIER_3_SUPPLIER_FITMENT_CLAIM", "LOW", "CN", "cloud-DB", "Repair-tool maker with film-cutting line; official site not captured"),
    ("DIYFixTool (China Phonefix)", "hydrogel_template_system", "https://www.diyfixtool.com/", "https://www.diyfixtool.com/products/tl-168-smart-screen-protector-cutting-machine-for-phone-glass-protect-film-cutter", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "exported", "Distributor of TL-168 cutter + template packs"),
    ("REWA Technology", "hydrogel_template_system", "https://www.rewa.tech/", "https://shop.rewa.tech/detail/refox-screen-protector-cutting-machine-set-with-300pcs-film.html", "MARKETPLACE_AGGREGATOR", "MEDIUM", "CN", "exported", "Repair-industry retailer distributing REFOX cutters + template sets"),

    # ---------- display-module suppliers ----------
    ("DisplayModule", "display_module_supplier", "https://www.displaymodule.com/", "https://www.displaymodule.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "CN", "XLSX/CSV/exported", "Custom LCD/TFT/OLED module wholesaler with structured catalog"),
    ("ORIWHIZ", "display_module_supplier", "https://oriwhiz.com/", "https://oriwhiz.com/pages/mobile-phone-lcd-screen-supplier-wholesale-factory", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "CN", "exported", "Shenzhen LCD factory: iPhone/Samsung/Huawei/Xiaomi spare parts"),
    ("Heshunyi Technology (HSY LCD)", "display_module_supplier", "https://www.hsylcd.com/", "https://www.hsylcd.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "CN", "exported", "Premium mobile LCD & parts manufacturer"),
    ("Forward Machine Factory", "display_module_supplier", "https://forwardtools.com/", "https://forwardtools.com/mobile-phone-lcd-screen-wholesale", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "exported", "LCD screen wholesale"),
    ("Shenzhen Hengweiye (ZY LCD Factory)", "display_module_supplier", "https://www.linkedin.com/company/iphone-lcd-factory", "https://www.linkedin.com/company/iphone-lcd-factory", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "exported", "ZY iPhone LCD/OLED factory, ISO-certified"),
    ("Shenzhen Fengxunda Electronics", "display_module_supplier", "https://szfxd.en.alibaba.com/", "https://szfxd.en.alibaba.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "exported", "LCD assembly supplier (Alibaba storefront)"),
    ("Shenzhen Aishang Times", "display_module_supplier", "https://www.made-in-china.com/showroom/assdmobile/", "https://www.made-in-china.com/showroom/assdmobile/product-detailBFmfCSdHlEYZ/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "LOW", "CN", "exported", "GX/JK/RJ/ZY LCD-OLED-incell display supplier"),
    ("Fizon Parts", "display_module_supplier", "https://fizonparts.com/", "https://fizonparts.com/iphone-screen-replacement/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "exported", "Mobile LCD spare-parts supplier"),
    ("iPhoneScreenWholesale", "display_module_supplier", "https://iphonescreenwholesale.com/", "https://iphonescreenwholesale.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "exported", "iPhone & Samsung LCD OEM supplier"),
    ("Phone LCD Parts", "display_module_supplier", "https://www.phonelcdparts.com/", "https://www.phonelcdparts.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "US", "exported", "iPhone/iPad LCD parts wholesaler (USA)"),
    ("Made-in-China", "display_module_supplier", "https://www.made-in-china.com/", "https://www.made-in-china.com/manufacturers/mobile-phone-lcd.html", "MARKETPLACE_AGGREGATOR", "MEDIUM", "CN", "exported/HTML", "B2B marketplace directory of LCD manufacturers"),
    ("TradeWheel", "display_module_supplier", "https://www.tradewheel.com/", "https://www.tradewheel.com/mobile-phone-lcds/", "MARKETPLACE_AGGREGATOR", "LOW", "US", "HTML", "B2B marketplace of phone-LCD dealers"),
    ("Global Sources", "display_module_supplier", "https://www.globalsources.com/", "https://www.globalsources.com/china-suppliers/mobile-lcd.htm", "MARKETPLACE_AGGREGATOR", "LOW", "HK", "HTML", "B2B supplier directory"),
    ("Alibaba (electronics)", "display_module_supplier", "https://electronics.alibaba.com/", "https://electronics.alibaba.com/supplier/mobile-phone-screen-wholesale", "MARKETPLACE_AGGREGATOR", "LOW", "CN", "HTML", "Marketplace of verified phone-screen suppliers"),
    ("Accio", "display_module_supplier", "https://www.accio.com/", "https://www.accio.com/supplier/mobile-display-manufacturers-in-china", "MARKETPLACE_AGGREGATOR", "LOW", "Unknown", "HTML", "Sourcing aggregator listing display manufacturers"),

    # ---------- screen-protector suppliers ----------
    ("WeAccessory", "screen_protector_supplier", "https://www.weaccessory.com/", "https://www.weaccessory.com/lists/screen-protector-wholesale.html", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "CN", "exported", "Screen-protector + case wholesale, per-model coverage"),
    ("Parts4cells", "screen_protector_supplier", "https://parts4cells.com/", "https://parts4cells.com/tempered-glass.html", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "US", "exported", "Tempered glass & protector wholesale"),
    ("CustomLogoCases", "screen_protector_supplier", "https://www.customlogocases.com/", "https://www.customlogocases.com/phone-cases/tempered-glass-screen-protectors/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "LOW", "CN", "exported", "Bulk tempered-glass protectors"),
    ("USA Cell Inc", "screen_protector_supplier", "https://usacellinc.com/", "https://usacellinc.com/wholesale-tempered-glass", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "US", "exported", "Tempered glass for every current iPhone/Galaxy/Motorola/Pixel model"),
    ("POWELL", "screen_protector_supplier", "https://i-powell.com/", "https://i-powell.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "exported", "Glass screen-protector manufacturer (8y R&D)"),
    ("CoEven", "screen_protector_supplier", "https://coeven.com/", "https://coeven.com/screen-protectors-wholesale/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "exported", "4 protector series across most models/brands"),
    ("G-Tel Glass Factory", "screen_protector_supplier", "https://www.gtelglass.com/", "https://www.gtelglass.com/blogs/news/wholesale-tempered-glass-screen-protector-g-tel", "TIER_3_SUPPLIER_FITMENT_CLAIM", "LOW", "CN", "exported", "Protector manufacturer, full-spectrum compatibility"),
    ("HLC Wholesale", "screen_protector_supplier", "https://www.hlcwholesale.com/", "https://www.hlcwholesale.com/tempered-glass.html", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "US", "exported", "Bulk tempered glass: iPhone/Samsung/iPad/MacBook"),
    ("Nillkin", "screen_protector_supplier", "https://www.nillkin.com/", "https://www.gadgetdetail.com/smartphone-case-makers-you-can-trust/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "exported", "Protector + case brand, strong SEA/CN coverage"),
    ("Surplus Giant", "screen_protector_supplier", "https://www.surplusgiant.com/", "https://www.surplusgiant.com/brands/spigen", "MARKETPLACE_AGGREGATOR", "LOW", "US", "exported", "Wholesale/surplus reseller of protectors & accessories"),

    # ---------- case / accessory suppliers ----------
    ("LovingCase", "case_accessory_supplier", "https://www.lovingcase.com/", "https://www.lovingcase.com/product-category/wholesale-custom-phone-cases-covers/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "exported", "Bulk cases: iPhone/Galaxy/Huawei/Google, TPU/PC/leather"),
    ("Hishell (Shenzhen Gobay)", "case_accessory_supplier", "https://hishell.com/", "https://hishell.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "exported", "OEM/ODM phone-case factory"),
    ("PhoneCase.cn", "case_accessory_supplier", "https://www.phonecase.cn/", "https://www.phonecase.cn/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "LOW", "CN", "exported", "Case manufacturer factory site (Hishell group)"),
    ("Spigen", "case_accessory_supplier", "https://www.spigen.com/", "https://www.spigen.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "KR", "HTML/exported", "Cases + protectors, per-model catalog"),
    ("Ringke", "case_accessory_supplier", "https://www.ringkestore.com/", "https://www.ringkestore.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "KR", "HTML/exported", "Per-model case + protector collections"),
    ("OtterBox", "case_accessory_supplier", "https://www.otterbox.eu/", "https://www.otterbox.eu/collections/cases", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "US", "HTML", "Premium cases, per-model fitment"),
    ("Urban Armor Gear (UAG)", "case_accessory_supplier", "https://www.urbanarmorgear.com/", "https://www.urbanarmorgear.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "US", "HTML", "Rugged per-model cases & accessories"),
    ("Guangzhou E11 Communication", "case_accessory_supplier", "", "https://www.accio.com/plp/mobile-cover-same-model-list", "TIER_3_SUPPLIER_FITMENT_CLAIM", "LOW", "CN", "exported", "Flip covers incl. TECNO models (discovered via aggregator; site not captured)"),
    ("GadgetDetail (case-maker directory)", "case_accessory_supplier", "https://www.gadgetdetail.com/", "https://www.gadgetdetail.com/smartphone-case-makers-you-can-trust/", "MARKETPLACE_AGGREGATOR", "LOW", "Unknown", "HTML", "Editorial directory of trustworthy case makers"),
    ("Newegg (cases)", "case_accessory_supplier", "https://www.newegg.com/", "https://www.newegg.com/global/ae-en/Case-Cases-Covers/BrandSubCat/ID-56292-612/", "MARKETPLACE_AGGREGATOR", "LOW", "US", "HTML", "Retail marketplace, per-model case compatibility filters"),

    # ---------- spare-parts cross-reference catalogs ----------
    ("Maxbhi", "spare_parts_catalog", "https://www.maxbhi.com/", "https://www.maxbhi.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "IN", "exported/HTML", "Very large mobile spare-parts + accessories catalog"),
    ("MobileSentrix", "spare_parts_catalog", "https://www.mobilesentrix.com/", "https://www.mobilesentrix.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "US", "exported", "Major US repair-parts distributor, per-model parts"),
    ("THCEL", "spare_parts_catalog", "https://thcel.com/", "https://thcel.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "CN", "exported", "Broad spare-parts catalog across 12+ brands"),
    ("REPART (iRepart)", "spare_parts_catalog", "https://irepart.com/", "https://irepart.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "CN", "exported", "Wholesale cell-phone parts manufacturer/supplier"),
    ("eTech Parts Plus", "spare_parts_catalog", "https://www.etechparts.com/", "https://www.etechparts.com/wholesale", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "US", "exported", "Wholesale cell-phone parts, all major brands"),
    ("Mobilax", "spare_parts_catalog", "https://www.mobilax.com/", "https://www.mobilax.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "FR", "exported", "OEM iPhone & Samsung parts wholesale"),
    ("Parts4Repair", "spare_parts_catalog", "https://www.parts4repair.com/", "https://www.parts4repair.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "US", "exported", "Smartphone/tablet repair parts wholesale & retail"),
    ("DeviceParts", "spare_parts_catalog", "https://www.deviceparts.com/", "https://www.deviceparts.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "US", "exported", "Phone/tablet/laptop parts (Apple/Samsung/Huawei)"),
    ("Injured Gadgets", "spare_parts_catalog", "https://www.injuredgadgets.com/", "https://www.injuredgadgets.com/", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "US", "exported", "US repair-parts distributor, per-model parts"),
    ("iFixit (parts)", "spare_parts_catalog", "https://www.ifixit.com/", "https://www.ifixit.com/Parts/Phone", "TIER_2_TRUSTED_REPAIR_REFERENCE", "HIGH", "US", "HTML/structured", "Well-documented per-model parts + repair references"),

    # ---------- official / manufacturer device-evidence sources ----------
    ("GSMArena", "official_device_evidence", "https://www.gsmarena.com/", "https://www.gsmarena.com/", "TIER_2_TRUSTED_REPAIR_REFERENCE", "CRITICAL", "Unknown", "HTML/structured", "Device spec database incl. model codes and dimensions", 2000, 12000, 3000, 2000),
    ("Apple Self Service Repair", "official_device_evidence", "https://support.apple.com/self-service-repair", "https://support.apple.com/self-service-repair", "TIER_1_MANUFACTURER_SERVICE_EVIDENCE", "HIGH", "US", "PDF", "Official Apple parts + repair manuals (manufacturer evidence)"),
    ("Samsung Support", "official_device_evidence", "https://www.samsung.com/", "https://www.samsung.com/uk/support/mobile-devices/how-to-find-the-model-and-serial-number-of-my-product/", "TIER_1_MANUFACTURER_SERVICE_EVIDENCE", "HIGH", "KR", "HTML/PDF", "Official Samsung model-code lookup + support docs"),
    ("IMEI.org", "official_device_evidence", "https://imei.org/", "https://imei.org/device-specifications/samsung", "TIER_2_TRUSTED_REPAIR_REFERENCE", "MEDIUM", "Unknown", "HTML", "Device technical specifications reference"),
    ("ManualsLib", "official_device_evidence", "https://www.manualslib.com/", "https://www.manualslib.com/manual/3337799/Samsung-Sm-S918b.html", "TIER_2_TRUSTED_REPAIR_REFERENCE", "MEDIUM", "Unknown", "PDF", "Hosted OEM service manuals (per model code)"),
    ("mobilephone-manualsonline", "official_device_evidence", "https://www.mobilephone-manualsonline.com/", "https://www.mobilephone-manualsonline.com/samsung/samsung-pdf-schematics-and-diagrams/", "TIER_2_TRUSTED_REPAIR_REFERENCE", "MEDIUM", "Unknown", "PDF", "Samsung schematics & service manuals"),
    ("service-manuals-schematics", "official_device_evidence", "https://service-manuals-schematics.com/", "https://service-manuals-schematics.com/index.php?id=Samsung", "TIER_2_TRUSTED_REPAIR_REFERENCE", "MEDIUM", "Unknown", "PDF", "Service manuals / parts lists"),
    ("eServiceInfo", "official_device_evidence", "https://www.eserviceinfo.com/", "https://www.eserviceinfo.com/equipment_mfg/Samsung_10.html", "TIER_2_TRUSTED_REPAIR_REFERENCE", "MEDIUM", "Unknown", "PDF", "Samsung service manuals & schematics"),
    ("S-Manuals", "official_device_evidence", "https://www.s-manuals.com/", "https://www.s-manuals.com/phone/samsung", "TIER_2_TRUSTED_REPAIR_REFERENCE", "LOW", "Unknown", "PDF", "Free Samsung phone service manuals"),
    ("GSMArena Model-Code Guide", "official_device_evidence", "https://gsmarena1.com/", "https://gsmarena1.com/samsung-model-code-lookup-a-complete-guide/", "TIER_2_TRUSTED_REPAIR_REFERENCE", "LOW", "Unknown", "HTML", "Samsung model-code lookup reference"),

    # ---------- Egyptian-market sources (Egyptian market relevance) ----------
    ("Trade-Point W.L.L", "spare_parts_catalog", "https://www.cellpex.com/wholesaler-supplier/86643", "https://www.cellpex.com/wholesaler-supplier/86643", "TIER_3_SUPPLIER_FITMENT_CLAIM", "HIGH", "EG", "exported", "New Cairo wholesale: phones/tablets/accessories/spare parts"),
    ("ABOALNOOR", "spare_parts_catalog", "https://www.cellpex.com/wholesaler-supplier/88264", "https://www.cellpex.com/wholesaler-supplier/88264", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "EG", "exported", "Cairo wholesaler: phones/tablets/accessories/spare parts"),
    ("RayaShop", "case_accessory_supplier", "https://www.rayashop.com/", "https://www.rayashop.com/en/mobile-accessories", "TIER_3_SUPPLIER_FITMENT_CLAIM", "MEDIUM", "EG", "HTML", "Egyptian accessories retailer (Raya group)"),
    ("Cellpex", "marketplace_aggregator", "https://www.cellpex.com/", "https://www.cellpex.com/", "MARKETPLACE_AGGREGATOR", "LOW", "Global", "HTML", "Wholesaler/supplier directory incl. Egyptian distributors"),
    ("Go4WorldBusiness", "marketplace_aggregator", "https://www.go4worldbusiness.com/", "https://www.go4worldbusiness.com/suppliers/egypt/mobile.html", "MARKETPLACE_AGGREGATOR", "LOW", "EG", "HTML", "B2B directory of Egyptian mobile suppliers"),
]


def build_records():
    """Expand SEED into full candidate records (contacts empty, estimates from category defaults / overrides)."""
    out = []
    for i, s in enumerate(SEED, 1):
        org, cat, web, ev, tier, pri, country, fmt, note = s[:9]
        rmin, rmax, claims, edges = tuple(s[9:13]) if len(s) >= 13 else CATEGORY_DEFAULTS[cat]
        out.append({
            "source_candidate_id": f"cand-{i:03d}-{cat.split('_')[0]}",
            "organization": org, "country": country, "website": web,
            "source_category": cat, "catalog_categories": [cat.replace("_", " ")],
            "supported_brands": _BROAD, "expected_catalog_format": fmt,
            "estimated_rows_min": rmin, "estimated_rows_max": rmax,
            "estimated_fitment_claims": claims, "estimated_compatibility_edges": edges,
            "public_catalog_available": True if cat != "official_device_evidence" else "reference",
            "contact_email": "", "WhatsApp": "", "Telegram": "",
            "source_tier_candidate": tier, "authorization_status": "NOT_CONTACTED",
            "acquisition_priority": pri, "discovery_evidence_url": ev,
            "contact_status": "DISCOVERED", "next_action": "qualify + prepare outreach draft",
            "notes": note,
        })
    return out
