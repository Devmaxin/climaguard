// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ClimaGuardReceipt} from "../src/ClimaGuardReceipt.sol";

interface Vm {
    function prank(address sender) external;
    function expectRevert(bytes4 revertData) external;
    function expectRevert(bytes calldata revertData) external;
}

contract MockFactory {
    mapping(address => bool) public cpus;

    function setCPU(address processor, bool allowed) external {
        cpus[processor] = allowed;
    }

    function isCPU(address processor) external view returns (bool) {
        return cpus[processor];
    }
}

contract MockProcessor {
    bytes public netlistBytes;
    bytes public result = hex"01";
    bool public shouldRevert;
    bool public circuitInfoReverts;
    uint32 public nIn = 17;
    uint32 public nOut = 1;
    uint32 public nState = 0;

    constructor(bytes memory initialNetlist) {
        netlistBytes = initialNetlist;
    }

    function setNetlist(bytes calldata value) external {
        netlistBytes = value;
    }

    function setResult(bytes calldata value) external {
        result = value;
    }

    function setShouldRevert(bool value) external {
        shouldRevert = value;
    }

    function setCircuitInfoReverts(bool value) external {
        circuitInfoReverts = value;
    }

    function setMetadata(uint32 nIn_, uint32 nOut_, uint32 nState_) external {
        nIn = nIn_;
        nOut = nOut_;
        nState = nState_;
    }

    function eval(uint256, bytes calldata) external view returns (bytes memory) {
        if (shouldRevert) revert("eval failed");
        return result;
    }

    function netlist(uint256) external view returns (bytes memory) {
        return netlistBytes;
    }

    function circuitInfo(uint256) external view returns (uint32, uint32, uint32, uint32) {
        if (circuitInfoReverts) revert("circuitInfo failed");
        return (nIn, nOut, nState, 71);
    }
}

contract ClimaGuardReceiptTest {
    Vm private constant VM = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    bytes internal constant NETLIST =
        hex"0000001100001100000001000013000000140000140000001000001000000015000016000000170000170000000f00000f000000180000190000001a00001a0000000e00000e0000001b00001c0000001d00001d0000000d00000d0000001e00001f000000200000200000000c00000c00000021000022000000230000230000000b00000b00000024000025000000260000260000000a00000a0000002700002800000029000029000000090000090000002a00002b0000002c00002c000000080000080000002d00002e0000002f00002f000000070000070000003000003100000032000032000000000000000000003300003300000034000035000000300000070000003700003700000006000006000000380000390000003a00003a000000050000050000003b00003c0000003d00003d000000040000040000003e00003f000000400000400000003600003600000041000041000000420000430000003e0000040000004500004500000003000003000000460000470000004800004800000044000044000000490000490000004a00004b000000460000030000004d00004d000000020000020000004e00004f000000500000500000004c00004c00000051000051000000520000530000004e00000200000055000055000000540000540000005700001200000058000058";
    bytes32 internal constant POLICY_ID = keccak256("climaguard.wind_alert.v1");
    address internal constant RECORDER = address(0xBEEF);
    address internal constant OTHER = address(0xCAFE);

    MockFactory internal factory;
    MockProcessor internal processor;
    ClimaGuardReceipt internal receipt;

    function setUp() public {
        factory = new MockFactory();
        processor = new MockProcessor(NETLIST);
        factory.setCPU(address(processor), true);
        receipt =
            new ClimaGuardReceipt(address(factory), address(processor), 1, POLICY_ID, 1, keccak256(NETLIST), RECORDER);
    }

    function testConstructorPinsConfiguration() public view {
        assertEq(receipt.factory(), address(factory));
        assertEq(receipt.processor(), address(processor));
        assertEq(receipt.circuitId(), 1);
        assertEq(receipt.policyId(), POLICY_ID);
        assertEq(receipt.policyVersion(), 1);
        assertEq(receipt.netlistHash(), keccak256(NETLIST));
        assertEq(receipt.recorder(), RECORDER);
    }

    function testRecordsTrueDecisionFromProcessor() public {
        VM.prank(RECORDER);
        uint256 id = receipt.record(hex"270001", bytes32(uint256(7)));

        assertEq(id, 1);
        assertEq(receipt.receiptCount(), 1);

        ClimaGuardReceipt.Receipt memory stored = receipt.getReceipt(id);
        assertTrue(stored.decision);
        assertEq(stored.policyId, POLICY_ID);
        assertEq(stored.policyVersion, 1);
        assertEq(stored.processor, address(processor));
        assertEq(stored.circuitId, 1);
        assertEq(stored.netlistHash, keccak256(NETLIST));
        assertEq(keccak256(stored.inputs), keccak256(hex"270001"));
        assertEq(stored.evidenceHash, bytes32(uint256(7)));
        assertTrue(stored.blockNumber > 0);
        assertTrue(stored.recordedAt > 0);
    }

    function testRecordsFalseDecisionFromProcessor() public {
        processor.setResult(hex"00");

        VM.prank(RECORDER);
        uint256 id = receipt.record(hex"260001", bytes32(uint256(8)));

        assertFalse(receipt.getReceipt(id).decision);
    }

    function testOnlyRecorderCanRecord() public {
        VM.expectRevert(ClimaGuardReceipt.NotRecorder.selector);
        receipt.record(hex"270001", bytes32(uint256(1)));
    }

    function testRejectsCallerSuppliedDecisionSelector() public {
        (bool success,) = address(receipt)
            .call(abi.encodeWithSignature("record(bytes,bytes32,bool)", hex"270001", bytes32(uint256(1)), true));

        assertFalse(success);
    }

    function testRejectsInvalidInputLength() public {
        VM.prank(RECORDER);
        VM.expectRevert(ClimaGuardReceipt.InvalidInputLength.selector);
        receipt.record(hex"2700", bytes32(uint256(1)));
    }

    function testRejectsDuplicateReceipt() public {
        bytes memory input = hex"270001";
        bytes32 evidenceHash = bytes32(uint256(9));

        VM.prank(RECORDER);
        receipt.record(input, evidenceHash);

        bytes32 expectedKey = keccak256(abi.encode(POLICY_ID, input, evidenceHash));

        VM.prank(RECORDER);
        VM.expectRevert(abi.encodeWithSelector(ClimaGuardReceipt.DuplicateReceipt.selector, expectedKey));
        receipt.record(input, evidenceHash);
    }

    function testRejectsMalformedProcessorResponses() public {
        bytes[3] memory responses = [bytes(""), bytes(hex"02"), bytes(hex"0100")];

        for (uint256 index = 0; index < responses.length; index++) {
            processor.setResult(responses[index]);

            VM.prank(RECORDER);
            VM.expectRevert(ClimaGuardReceipt.MalformedResult.selector);
            receipt.record(hex"270001", bytes32(uint256(10 + index)));
        }
    }

    function testRejectsFailedEvaluation() public {
        processor.setShouldRevert(true);

        VM.prank(RECORDER);
        VM.expectRevert(ClimaGuardReceipt.EvaluationFailed.selector);
        receipt.record(hex"270001", bytes32(uint256(20)));
    }

    function testRejectsIneligibleInput() public {
        VM.prank(RECORDER);
        VM.expectRevert(ClimaGuardReceipt.IneligibleInput.selector);
        receipt.record(hex"270000", bytes32(uint256(22)));
    }

    function testRejectsZeroEvidenceHash() public {
        VM.prank(RECORDER);
        VM.expectRevert(ClimaGuardReceipt.InvalidEvidenceHash.selector);
        receipt.record(hex"270001", bytes32(0));
    }

    function testRejectsNonCanonicalInputEncoding() public {
        VM.prank(RECORDER);
        VM.expectRevert(ClimaGuardReceipt.InvalidInputEncoding.selector);
        receipt.record(hex"270003", bytes32(uint256(23)));
    }

    function testRejectsChangedCircuitMetadata() public {
        processor.setMetadata(17, 2, 0);

        VM.prank(RECORDER);
        VM.expectRevert(ClimaGuardReceipt.CircuitMetadataMismatch.selector);
        receipt.record(hex"270001", bytes32(uint256(24)));
    }

    function testRejectsCircuitInfoFailureOnRecord() public {
        processor.setCircuitInfoReverts(true);

        VM.prank(RECORDER);
        VM.expectRevert(ClimaGuardReceipt.CircuitMetadataUnavailable.selector);
        receipt.record(hex"270001", bytes32(uint256(25)));
    }

    function testRejectsRegistrationLossOnRecord() public {
        factory.setCPU(address(processor), false);

        VM.prank(RECORDER);
        VM.expectRevert(ClimaGuardReceipt.NotRegisteredProcessor.selector);
        receipt.record(hex"270001", bytes32(uint256(26)));
    }

    function testRejectsChangedNetlist() public {
        processor.setNetlist(hex"00000000000001");

        VM.prank(RECORDER);
        VM.expectRevert(ClimaGuardReceipt.NetlistMismatch.selector);
        receipt.record(hex"270001", bytes32(uint256(21)));
    }

    function testRejectsUnregisteredProcessorInConstructor() public {
        MockFactory otherFactory = new MockFactory();

        VM.expectRevert(ClimaGuardReceipt.NotRegisteredProcessor.selector);
        new ClimaGuardReceipt(address(otherFactory), address(processor), 1, POLICY_ID, 1, keccak256(NETLIST), RECORDER);
    }

    function testRejectsZeroCircuitIdInConstructor() public {
        VM.expectRevert(ClimaGuardReceipt.InvalidConfiguration.selector);
        new ClimaGuardReceipt(address(factory), address(processor), 0, POLICY_ID, 1, keccak256(NETLIST), RECORDER);
    }

    function testRejectsWrongNetlistHashInConstructor() public {
        VM.expectRevert(ClimaGuardReceipt.NetlistMismatch.selector);
        new ClimaGuardReceipt(address(factory), address(processor), 1, POLICY_ID, 1, keccak256(hex"deadbeef"), RECORDER);
    }

    function testRejectsWrongMetadataInConstructor() public {
        processor.setMetadata(16, 1, 0);

        VM.expectRevert(ClimaGuardReceipt.CircuitMetadataMismatch.selector);
        new ClimaGuardReceipt(address(factory), address(processor), 1, POLICY_ID, 1, keccak256(NETLIST), RECORDER);
    }

    function testRejectsCircuitInfoFailureInConstructor() public {
        processor.setCircuitInfoReverts(true);

        VM.expectRevert(ClimaGuardReceipt.CircuitMetadataUnavailable.selector);
        new ClimaGuardReceipt(address(factory), address(processor), 1, POLICY_ID, 1, keccak256(NETLIST), RECORDER);
    }

    function testRejectsZeroRecorderInConstructor() public {
        VM.expectRevert(ClimaGuardReceipt.ZeroAddress.selector);
        new ClimaGuardReceipt(address(factory), address(processor), 1, POLICY_ID, 1, keccak256(NETLIST), address(0));
    }

    function testRecorderRotation() public {
        receipt.setRecorder(OTHER);

        VM.prank(RECORDER);
        VM.expectRevert(ClimaGuardReceipt.NotRecorder.selector);
        receipt.record(hex"270001", bytes32(uint256(30)));

        VM.prank(OTHER);
        uint256 id = receipt.record(hex"270001", bytes32(uint256(30)));
        assertEq(id, 1);
    }

    function testOnlyOwnerCanRotateRecorder() public {
        VM.prank(RECORDER);
        VM.expectRevert(ClimaGuardReceipt.NotOwner.selector);
        receipt.setRecorder(OTHER);
    }

    function testRecorderCannotBeZero() public {
        VM.expectRevert(ClimaGuardReceipt.ZeroAddress.selector);
        receipt.setRecorder(address(0));
    }

    function assertTrue(bool condition) internal pure {
        require(condition, "expected true");
    }

    function assertFalse(bool condition) internal pure {
        require(!condition, "expected false");
    }

    function assertEq(uint256 left, uint256 right) internal pure {
        require(left == right, "uint mismatch");
    }

    function assertEq(address left, address right) internal pure {
        require(left == right, "address mismatch");
    }

    function assertEq(bytes32 left, bytes32 right) internal pure {
        require(left == right, "bytes32 mismatch");
    }
}
