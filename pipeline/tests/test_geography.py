from dm import geography


def test_plain_county_maps_to_itself():
    assert geography.to_2023("48453", 2015) == "48453"


def test_geography_bedford_city_merges():
    assert geography.to_2023("51515", 2010) == "51019"
    assert geography.to_2023("51019", 2012) == "51019"


def test_geography_shannon_renamed_oglala_lakota():
    assert geography.to_2023("46113", 2012) == "46102"
    assert geography.to_2023("46102", 2020) == "46102"


def test_wade_hampton_renamed_kusilvak():
    assert geography.to_2023("02270", 2014) == "02158"
    assert geography.to_2023("02158", 2018) == "02158"


def test_geography_connecticut_planning_regions():
    old = ["09001", "09003", "09005", "09007", "09009", "09011", "09013", "09015"]
    for fips in old:
        assert geography.to_2023(fips, 2010) is None
        assert geography.to_2023(fips, 2022) is None
    for fips in ("09110", "09120", "09130", "09140", "09150", "09160", "09170", "09180", "09190"):
        assert geography.to_2023(fips, 2024) == fips


def test_old_alaska_areas_cannot_be_allocated():
    for fips in ("02201", "02232", "02261", "02280"):
        assert geography.to_2023(fips, 2012) is None


def test_unallocated_rows_and_non_state_codes_dropped():
    assert geography.to_2023("02000", 2010) is None  # Alaska Balance of State
    assert geography.to_2023("23000", 2010) is None  # Maine Unorganized Territory
    assert geography.to_2023("09000", 2010) is None  # a state total
    assert geography.to_2023("52003", 2012) is None  # Virgin Islands
    assert geography.to_2023("72001", 2020) is None  # Puerto Rico municipio


def test_cases_have_required_fields():
    assert geography.CASES
    for case in geography.CASES:
        assert set(case) >= {"old", "new", "kind", "note"}
        assert case["kind"] in {"merge", "split", "rename", "replace"}
        assert case["note"]


def test_state_abbreviations_cover_every_state():
    assert set(geography.STATE_ABBR) == set(geography.STATES)
    assert geography.STATE_ABBR["48"] == "TX" and geography.STATE_ABBR["11"] == "DC"
