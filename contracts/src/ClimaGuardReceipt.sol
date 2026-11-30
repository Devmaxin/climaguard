// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface ITapeOutProcessor {
    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory);
    function netlist(uint256 id) external view returns (bytes memory);
    function circuitInfo(uint256 id) external view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount);
}

interface ITapeOutFactory {
    function isCPU(address processor) external view returns (bool);
}

/**
 * A non-upgradeable record of one ClimaGuard policy decision.
 *
 * The contract never accepts a caller-supplied decision. It calls the pinned
 * TapeOut processor's read-only `eval` and stores exactly what that circuit
 * returned.
 *
 * Pinned on-chain: processor registration, circuit pin metadata, circuit id,
 * netlist bytes, policy identity, and the recorder. NOT pinned on-chain: the
 * beacon implementation behind a processor proxy. `netlist()` does not expose
 * an implementation address, and a proxy runtime code hash is not an
 * implementation hash. The evaluator implementation is therefore an explicit
 * trusted TapeOut upgrade boundary; see contracts/README.md.
 */
contract ClimaGuardReceipt {
    error ZeroAddress();
    error InvalidConfiguration();
    error NotRegisteredProcessor();
    error CircuitMetadataUnavailable();
    error CircuitMetadataMismatch();
    error NetlistMismatch();
    error InvalidInputLength();
    error InvalidInputEncoding();
    error IneligibleInput();
    error InvalidEvidenceHash();
    error DuplicateReceipt(bytes32 receiptKey);
    error EvaluationFailed();
    error MalformedResult();
    error NotRecorder();
    error NotOwner();

    uint256 public constant REQUIRED_INPUT_LENGTH = 3;
    uint32 public constant EXPECTED_N_IN = 17;
    uint32 public constant EXPECTED_N_OUT = 1;
    uint32 public constant EXPECTED_N_STATE = 0;

    address public immutable factory;
    address public immutable processor;
    uint256 public immutable circuitId;
    bytes32 public immutable policyId;
    uint32 public immutable policyVersion;
    bytes32 public immutable netlistHash;

    address public owner;
    address public recorder;
    uint256 public receiptCount;

    mapping(bytes32 => bool) public usedReceiptKey;

    struct Receipt {
        bytes32 policyId;
        uint32 policyVersion;
        address processor;
        uint256 circuitId;
        bool decision;
        bytes inputs;
        bytes32 evidenceHash;
        bytes32 netlistHash;
        uint256 blockNumber;
        uint256 recordedAt;
    }

    mapping(uint256 => Receipt) private receipts;

    event ReceiptRecorded(
        uint256 indexed receiptId,
        bytes32 indexed policyId,
        address indexed processor,
        uint256 circuitId,
        bool decision,
        bytes inputs,
        bytes32 evidenceHash,
        bytes32 netlistHash,
        uint256 blockNumber,
        uint256 recordedAt
    );

    event RecorderChanged(address indexed previousRecorder, address indexed newRecorder);

    modifier onlyRecorder() {
        if (msg.sender != recorder) revert NotRecorder();
        _;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(
        address factory_,
        address processor_,
        uint256 circuitId_,
        bytes32 policyId_,
        uint32 policyVersion_,
        bytes32 netlistHash_,
        address recorder_
    ) {
        if (factory_ == address(0) || processor_ == address(0) || recorder_ == address(0)) {
            revert ZeroAddress();
        }
        if (circuitId_ == 0 || policyId_ == bytes32(0) || policyVersion_ == 0 || netlistHash_ == bytes32(0)) {
            revert InvalidConfiguration();
        }

        factory = factory_;
        processor = processor_;
        circuitId = circuitId_;
        policyId = policyId_;
        policyVersion = policyVersion_;
        netlistHash = netlistHash_;
        owner = msg.sender;
        recorder = recorder_;

        _assertRegistered();
        _assertCircuitMetadata();

        // Constructor verification pins the exact circuit bytes. record()
        // re-checks the bytes and pin metadata. It cannot detect an evaluator
        // implementation change behind a beacon; that remains a trusted
        // TapeOut upgrade boundary, explicitly documented in README.md.
        if (keccak256(ITapeOutProcessor(processor).netlist(circuitId)) != netlistHash) {
            revert NetlistMismatch();
        }
    }

    function setRecorder(address newRecorder) external onlyOwner {
        if (newRecorder == address(0)) revert ZeroAddress();
        address previous = recorder;
        recorder = newRecorder;
        emit RecorderChanged(previous, newRecorder);
    }

    /**
     * Record one decision. `inputs` is the exact TAP-02 packed policy input
     * (3 bytes for the frozen 17-bit circuit). `evidenceHash` commits to the
     * off-chain, derived evidence summary.
     */
    function record(bytes calldata inputs, bytes32 evidenceHash) external onlyRecorder returns (uint256 receiptId) {
        if (inputs.length != REQUIRED_INPUT_LENGTH) revert InvalidInputLength();
        if ((uint8(inputs[2]) & 0xfe) != 0) revert InvalidInputEncoding();
        if ((uint8(inputs[2]) & 0x01) != 1) revert IneligibleInput();
        if (evidenceHash == bytes32(0)) revert InvalidEvidenceHash();

        _assertRegistered();
        _assertCircuitMetadata();

        bytes32 receiptKey = keccak256(abi.encode(policyId, inputs, evidenceHash));
        if (usedReceiptKey[receiptKey]) revert DuplicateReceipt(receiptKey);
        usedReceiptKey[receiptKey] = true;

        if (keccak256(ITapeOutProcessor(processor).netlist(circuitId)) != netlistHash) {
            revert NetlistMismatch();
        }

        bytes memory result;
        try ITapeOutProcessor(processor).eval(circuitId, inputs) returns (bytes memory output) {
            result = output;
        } catch {
            revert EvaluationFailed();
        }

        if (result.length != 1 || uint8(result[0]) > 1) revert MalformedResult();

        bool decision = uint8(result[0]) == 1;
        receiptId = ++receiptCount;

        receipts[receiptId] = Receipt({
            policyId: policyId,
            policyVersion: policyVersion,
            processor: processor,
            circuitId: circuitId,
            decision: decision,
            inputs: inputs,
            evidenceHash: evidenceHash,
            netlistHash: netlistHash,
            blockNumber: block.number,
            recordedAt: block.timestamp
        });

        emit ReceiptRecorded(
            receiptId,
            policyId,
            processor,
            circuitId,
            decision,
            inputs,
            evidenceHash,
            netlistHash,
            block.number,
            block.timestamp
        );
    }

    function getReceipt(uint256 receiptId) external view returns (Receipt memory) {
        return receipts[receiptId];
    }

    function _assertRegistered() internal view {
        if (!ITapeOutFactory(factory).isCPU(processor)) revert NotRegisteredProcessor();
    }

    function _assertCircuitMetadata() internal view {
        try ITapeOutProcessor(processor).circuitInfo(circuitId) returns (
            uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount
        ) {
            if (nIn != EXPECTED_N_IN || nOut != EXPECTED_N_OUT || nState != EXPECTED_N_STATE) {
                revert CircuitMetadataMismatch();
            }
            if (gateCount == 0) revert CircuitMetadataMismatch();
        } catch {
            revert CircuitMetadataUnavailable();
        }
    }
}
