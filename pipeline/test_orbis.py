# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under section 7: see LICENSING.md

"""pipeline/orbis/build.py: ORBIS's tables into the map's travel graph."""

import json
import pathlib
import unittest

from pipeline.orbis.build import build

NODES = '"id","label","x","y"\n50002,"Roma",41.89,12.48\n50001,"Ostia",41.75,12.29\n50003,"Alexandria",31.2,29.9\n'
EDGES = (
    '"source","target","km","days","expense","type"\n'
    '50001,50002,25,2.904,1.1,"upstream"\n'
    '50002,50001,25,1.2,0.5,"road"\n'
    '50001,50003,2000,12.346,30,"overseas"\n'
)
ROOT = pathlib.Path(__file__).resolve().parent.parent


class TestOrbis(unittest.TestCase):
    def test_keeps_every_node_and_edge_with_days_in_hundredths(self):
        g = build(NODES, EDGES, {"50002": "a000001"})
        self.assertEqual(g["nodes"], [[50001, None], [50002, "a000001"], [50003, None]])
        self.assertEqual(g["kinds"], ["upstream", "road", "overseas"])
        # Directed: Ostia to Rome up the river is not Rome to Ostia by road.
        self.assertEqual(
            g["edges"], [[50001, 50002, 290, 0], [50001, 50003, 1235, 2], [50002, 50001, 120, 1]]
        )
        self.assertIn("CC BY 3.0", g["_"])

    def test_refuses_a_match_to_no_node_and_an_edge_to_no_node(self):
        with self.assertRaises(SystemExit):
            build(NODES, EDGES, {"59999": "a000001"})
        with self.assertRaises(SystemExit):
            build(NODES, EDGES + '50001,59999,1,1,1,"road"\n', {})
        with self.assertRaises(SystemExit):
            build(NODES, EDGES + '50001,50002,1,0,1,"road"\n', {})

    def test_the_graph_in_git_is_built_from_the_crosswalk_in_git(self):
        graph = json.loads((ROOT / "content" / "orbis-graph.json").read_text("utf-8"))
        cw = json.loads((ROOT / "content" / "orbis-places.json").read_text("utf-8"))["nodes"]
        drawn = {str(i): ours for i, ours in graph["nodes"] if ours}
        self.assertEqual(drawn, {k: v["id"] for k, v in cw.items()})


if __name__ == "__main__":
    unittest.main()
