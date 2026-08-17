"""SCALE-02D public-feed endpoint seed — additional REAL, publicly-attributable supplier storefronts discovered via
public web search (each carries its evidence URL). These are candidate domains only; the orchestrator probes each for
an anonymous public Shopify/WooCommerce product feed and keeps only the ones that actually resolve. No private data.
"""
from __future__ import annotations

# (organization, domain, category, discovery_evidence_url)
NEW_DOMAINS = [
    # screen protectors
    ("Mighty Wireless", "mightywireless.com", "screen_protector_supplier", "https://mightywireless.com/product-list/screen-protectors/"),
    ("NewAsia", "newasia-online.com", "screen_protector_supplier", "https://www.newasia-online.com/pages/phone-screen-protector-wholesale"),
    # cases / accessories
    ("FashionTIY", "fashiontiy.com", "case_accessory_supplier", "https://www.fashiontiy.com/accessories-phone/cases.html"),
    ("Case Bulk", "casebulk.com", "case_accessory_supplier", "https://casebulk.com/"),
    ("M&M Merchandisers", "mmwholesale.com", "case_accessory_supplier", "https://mmwholesale.com/collections/wholesale-phone-accessories"),
    ("KIKO Wireless", "kikowireless.com", "case_accessory_supplier", "https://www.kikowireless.com/"),
    ("Entro Wholesale", "entrowholesale.com", "case_accessory_supplier", "https://www.entrowholesale.com/"),
    ("SupplyLeader", "supplyleader.com", "case_accessory_supplier", "https://supplyleader.com/cell-phones-accessories"),
    ("Nobility Wireless", "nobilitywireless.com", "case_accessory_supplier", "https://nobilitywireless.com/wholesale-phone-accessories/"),
    ("Valor Communication", "2valor.com", "case_accessory_supplier", "https://www.2valor.com/"),
    ("DollarDays", "dollardays.com", "case_accessory_supplier", "https://www.dollardays.com/wholesale-mobile-accessories.html"),
    # spare parts / display
    ("Cellspare", "cellspare.com", "spare_parts_catalog", "https://www.cellspare.com/"),
    ("Mengtor", "mengtor.com", "spare_parts_catalog", "https://www.mengtor.com/"),
    ("PhonePartPro", "phonepartpro.com", "spare_parts_catalog", "https://phonepartpro.com/"),
    ("Kracked Screens", "krackedscreensparts.com", "display_module_supplier", "https://www.krackedscreensparts.com/"),
    ("RepairPartsUSA", "repairpartsusa.com", "display_module_supplier", "https://repairpartsusa.com/"),
    ("GadgetFix", "gadgetfix.com", "spare_parts_catalog", "https://gadgetfix.com/"),
    ("Buku Wireless", "bukuwireless.com", "display_module_supplier", "https://www.bukuwireless.com/"),
    # second discovery batch
    ("XcellParts", "xcellparts.com", "spare_parts_catalog", "https://xcellparts.com/"),
    ("uBreakiFix Shop", "shop.ubreakifix.com", "case_accessory_supplier", "https://shop.ubreakifix.com/"),
    ("Runsun Case", "runsuncase.com", "case_accessory_supplier", "https://www.runsuncase.com/"),
    ("CaseTechHub", "casetechhub.com", "case_accessory_supplier", "https://www.casetechhub.com/"),
    ("Mous", "mous.com", "case_accessory_supplier", "https://www.mous.co/"),
    ("Evelatus", "evelatus.com", "screen_protector_supplier", "https://evelatus.com/tempered-glass-info"),
    ("WholesaleHunch", "wholesalehunch.com", "case_accessory_supplier", "https://wholesalehunch.com/wholesale-phone-cases/"),
    ("iPartsExpert", "ipartsexpert.com", "spare_parts_catalog", "https://ipartsexpert.com/"),
    # third discovery batch (regional + more independent stores)
    ("Crazyparts (AU)", "crazyparts.com.au", "spare_parts_catalog", "https://www.crazyparts.com.au/"),
    ("Phone Parts UK", "phoneparts.co.uk", "spare_parts_catalog", "https://phoneparts.co.uk/"),
    ("Cellphone Parts Canada", "cellphonepartscanada.com", "spare_parts_catalog", "https://cellphonepartscanada.com/"),
    ("Ufone Parts", "ufoneparts.com", "spare_parts_catalog", "https://ufoneparts.com/"),
    ("Beelan", "beelan.com", "case_accessory_supplier", "https://www.beelan.com/"),
    ("DFW Cellphones & Parts", "cellphoneandparts.com", "spare_parts_catalog", "https://cellphoneandparts.com/"),
    ("GadgetFix", "gadgetfix.com", "spare_parts_catalog", "https://gadgetfix.com/"),
    ("Wholesale Gadget Parts", "wholesalegadgetparts.com", "spare_parts_catalog", "https://www.wholesalegadgetparts.com/"),
    ("Injured Gadgets", "injuredgadgets.com", "spare_parts_catalog", "https://www.injuredgadgets.com/"),
    ("Screen Protector Cutting Machines", "screenprotectorcuttingmachines.com", "hydrogel_template_system", "https://screenprotectorcuttingmachines.com/"),
]

_PART_TYPE = {"display_module_supplier": "DISPLAY_ASSEMBLY", "screen_protector_supplier": "SCREEN_PROTECTOR",
              "hydrogel_template_system": "HYDROGEL_FILM", "case_accessory_supplier": "CASE",
              "spare_parts_catalog": "SPARE_PART", "official_device_evidence": "PART"}


def part_type_for(category):
    return _PART_TYPE.get(category, "PART")
