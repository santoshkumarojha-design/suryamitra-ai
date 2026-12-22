"""Plain arithmetic stand-ins, pickled so the loading path matches a real model. Not trained on anything."""


class DemoRoofAreaEstimator:
    demo = True

    def predict(self, rows: list[list[float]]) -> list[float]:
        """[[roof_area_m2, obstruction_fraction]] -> usable area in m2."""
        return [area * (1 - fraction) for area, fraction in rows]


class DemoShortfallEstimator:
    demo = True

    def predict(self, rows: list[list[float]]) -> list[float]:
        """[[expected_kwh, actual_kwh]] -> relative shortfall; 0.2 means 20% below expected."""
        return [(expected - actual) / expected for expected, actual in rows]
