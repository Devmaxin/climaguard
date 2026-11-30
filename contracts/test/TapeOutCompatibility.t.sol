// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title TapeOut compatibility probe
/// @notice Proves — against a real X Layer mainnet fork — that a Solidity
///         contract can call a deployed TapeOut processor's `eval()` and decode
///         its return value. It uses an already-deployed combinational circuit
///         as the probe. It does NOT prove that a ClimaGuard circuit exists:
///         ClimaGuard's own circuit has not been taped out yet.
///
/// Run with:
///   XLAYER_RPC_URL=https://rpc.xlayer.tech forge test --match-contract TapeOutCompatibility -vv
///
/// With no `XLAYER_RPC_URL` the tests skip, so plain `forge test` stays offline.

interface Vm {
    function envOr(string calldata name, string calldata defaultValue) external returns (string memory);
    function createSelectFork(string calldata urlOrAlias) external returns (uint256);
    function skip(bool skipTest) external;
    function deal(address account, uint256 give) external;
}

interface ITapeOutFactory {
    function isCPU(address processor) external view returns (bool);
}

interface ITapeOutProcessor {
    function eval(uint256 circuitId, bytes calldata inputs) external view returns (bytes memory);
    /// @dev Mirrors `ITapeOutProcessor` in ClimaGuardReceipt.sol exactly, down to
    ///      `uint32 gateCount`, so the probe proves the production declaration.
    function circuitInfo(uint256 circuitId)
        external
        view
        returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount);
    function netlist(uint256 circuitId) external view returns (bytes memory);
}

/// @notice The contract shape ClimaGuardReceipt uses in production: a plain
///         external `view` call inside try/catch.
contract TapeOutProbe {
    struct Evaluation {
        bool ok;
        bytes output;
        bytes error;
    }

    struct Metadata {
        bool ok;
        uint32 nIn;
        uint32 nOut;
        uint32 nState;
        uint32 gateCount;
    }

    function evaluate(address processor, uint256 circuitId, bytes calldata inputs)
        external
        view
        returns (Evaluation memory)
    {
        // Solidity cannot catch a return-data decoding failure, so an account
        // with no code must be rejected before the typed call is attempted.
        if (processor.code.length == 0) {
            return Evaluation({ok: false, output: "", error: "no_code"});
        }

        try ITapeOutProcessor(processor).eval(circuitId, inputs) returns (bytes memory output) {
            return Evaluation({ok: true, output: output, error: ""});
        } catch (bytes memory reason) {
            return Evaluation({ok: false, output: "", error: reason});
        }
    }

    function metadata(address processor, uint256 circuitId) external view returns (Metadata memory) {
        try ITapeOutProcessor(processor).circuitInfo(circuitId) returns (
            uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount
        ) {
            return Metadata({ok: true, nIn: nIn, nOut: nOut, nState: nState, gateCount: gateCount});
        } catch {
            return Metadata({ok: false, nIn: 0, nOut: 0, nState: 0, gateCount: 0});
        }
    }

    function netlistOf(address processor, uint256 circuitId) external view returns (bytes memory) {
        return ITapeOutProcessor(processor).netlist(circuitId);
    }
}

contract TapeOutCompatibilityTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    address private constant FACTORY = 0x1f09DAeFA827f02CBb40967cc91b259763760761;
    /// @dev CPU #460 ("youtape"), an existing processor with an on-chain
    ///      combinational circuit already recognised by the factory.
    address private constant PROCESSOR = 0xc97aC85B6364B3b20101E4dF198FEEDf648183fC;
    uint256 private constant PROBE_CIRCUIT_ID = 1;

    TapeOutProbe private probe;

    function setUp() public {
        string memory rpcUrl = vm.envOr("XLAYER_RPC_URL", string(""));
        if (bytes(rpcUrl).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpcUrl);
        probe = new TapeOutProbe();
    }

    /// @notice The factory recognises the processor, so `isCPU` passes the same
    ///         guard `ClimaGuardReceipt` applies at deploy time.
    function testFactoryRecognisesProcessor() public view {
        assertTrue(ITapeOutFactory(FACTORY).isCPU(PROCESSOR), "factory.isCPU must accept the processor");
    }

    /// @notice Metadata is readable and the probe circuit is combinational.
    function testCircuitMetadata() public view {
        TapeOutProbe.Metadata memory meta = probe.metadata(PROCESSOR, PROBE_CIRCUIT_ID);

        assertTrue(meta.ok, "circuitInfo must not revert");
        assertGt(meta.nIn, 0, "nIn");
        assertGt(meta.nOut, 0, "nOut");
        assertEq(meta.nState, 0, "probe circuit must be combinational");
        assertGt(meta.gateCount, 0, "gateCount");

        bytes memory netlist = probe.netlistOf(PROCESSOR, PROBE_CIRCUIT_ID);
        assertGt(netlist.length, 0, "netlist must be stored");
    }

    /// @notice Contract-to-contract `eval` succeeds, returns `nOut` bytes, and
    ///         encodes a boolean result.
    function testContractToContractEval() public view {
        TapeOutProbe.Metadata memory meta = probe.metadata(PROCESSOR, PROBE_CIRCUIT_ID);
        assertTrue(meta.ok, "metadata");

        bytes memory inputs = new bytes(meta.nIn);
        TapeOutProbe.Evaluation memory first = probe.evaluate(PROCESSOR, PROBE_CIRCUIT_ID, inputs);

        assertTrue(first.ok, "eval must succeed for a deployed circuit");
        assertEq(first.output.length, meta.nOut, "output length must equal nOut");
        assertBoolean(first.output, "one-byte output must be exactly 0x00 or 0x01");
    }

    /// @notice Evaluation is deterministic: the same input yields the same
    ///         output across calls, which is what the receipt contract relies
    ///         on when it re-evaluates at record time.
    function testEvalIsDeterministic() public view {
        bytes memory inputs = hex"03";
        TapeOutProbe.Evaluation memory a = probe.evaluate(PROCESSOR, PROBE_CIRCUIT_ID, inputs);
        TapeOutProbe.Evaluation memory b = probe.evaluate(PROCESSOR, PROBE_CIRCUIT_ID, inputs);

        assertTrue(a.ok && b.ok, "both calls succeed");
        assertEq(a.output, b.output, "output must be stable");
    }

    /// @notice Every input combination within the declared width either returns
    ///         a one-byte boolean or reverts cleanly — never a malformed value.
    function testAllInputsEncodeBooleanOutput() public view {
        TapeOutProbe.Metadata memory meta = probe.metadata(PROCESSOR, PROBE_CIRCUIT_ID);
        assertTrue(meta.ok, "metadata");
        assertLe(meta.nIn, 8, "probe loop stays bounded");

        uint256 combinations = 1 << meta.nIn;
        for (uint256 i = 0; i < combinations; i++) {
            bytes memory inputs = new bytes(meta.nIn);
            for (uint256 bit = 0; bit < meta.nIn; bit++) {
                if ((i >> bit) & 1 == 1) inputs[bit] = 0x01;
            }

            TapeOutProbe.Evaluation memory result = probe.evaluate(PROCESSOR, PROBE_CIRCUIT_ID, inputs);
            assertTrue(result.ok, "eval must not revert for a valid input");
            assertEq(result.output.length, meta.nOut, "output length");
            assertBoolean(result.output, "boolean output");
        }
    }

    /// @notice Failure paths are contained: an unknown circuit id and a
    ///         non-contract "processor" revert inside the probe's try/catch.
    function testContainedFailurePaths() public view {
        TapeOutProbe.Evaluation memory unknown = probe.evaluate(PROCESSOR, 999_999, hex"00");
        assertFalse(unknown.ok, "unknown circuit must not return a result");

        TapeOutProbe.Evaluation memory notAContract = probe.evaluate(address(0xBEEF), PROBE_CIRCUIT_ID, hex"00");
        assertFalse(notAContract.ok, "an account without code must not return a result");

        TapeOutProbe.Metadata memory missing = probe.metadata(PROCESSOR, 999_999);
        assertFalse(missing.ok, "metadata for an unknown circuit must not decode");
    }

    /// @dev Minimal assertion helpers so the suite needs no forge-std install.
    function assertTrue(bool value, string memory message) internal pure {
        require(value, message);
    }

    function assertFalse(bool value, string memory message) internal pure {
        require(!value, message);
    }

    function assertEq(uint256 a, uint256 b, string memory message) internal pure {
        require(a == b, message);
    }

    function assertEq(bytes memory a, bytes memory b, string memory message) internal pure {
        require(keccak256(a) == keccak256(b), message);
    }

    function assertGt(uint256 a, uint256 b, string memory message) internal pure {
        require(a > b, message);
    }

    function assertLe(uint256 a, uint256 b, string memory message) internal pure {
        require(a <= b, message);
    }

    /// @dev A one-byte result must be exactly 0x00 or 0x01. Comparing the byte
    ///      directly avoids the `uint8(0x100) == 0` truncation that a widened
    ///      comparison would hide.
    function assertBoolean(bytes memory output, string memory message) internal pure {
        require(output.length >= 1, message);
        require(output[0] == 0x00 || output[0] == 0x01, message);
    }
}
